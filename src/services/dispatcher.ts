import { MessageFlags, type Client, type EmbedBuilder, type MessageCreateOptions } from "discord.js";
import { sendDm } from "../discord/dm.js";
import { buildNewsEmbed, packEmbeds } from "../discord/embeds.js";
import type { NewsItem } from "../domain/types.js";
import type { NewsRepository } from "../storage/newsRepository.js";
import { isPaused, type SubscriptionRepository, type SubscriptionSettings } from "../storage/subscriptionRepository.js";
import { errorMessage, type Logger } from "../utils/logger.js";
import type { NewsSink } from "./newsPoller.js";
import { isDue, isQuietAt, limitItems, type NotificationPolicy } from "./notificationPolicy.js";

/** Plan d'envoi d'un abonnement, calculé sans effet de bord (testable). */
export interface DispatchPlan {
  readonly priority: NewsItem[];
  readonly general: NewsItem[];
}

/**
 * Règles de routage :
 * - une news qui touche un instrument prioritaire → "priority" ;
 * - sinon, selon le mode général : off = rien, marche = news de marché/macro, tout = tout.
 * Une news n'apparaît jamais dans les deux listes.
 */
export function planDispatch(
  items: readonly NewsItem[],
  settings: Pick<SubscriptionSettings, "generalMode">,
  priorityIds: ReadonlySet<string>,
): DispatchPlan {
  const priority = items.filter((item) => item.instruments.some((id) => priorityIds.has(id)));
  const prioritySet = new Set(priority);
  const general =
    settings.generalMode === "off"
      ? []
      : items.filter((item) => !prioritySet.has(item) && (settings.generalMode === "tout" || item.isMarketRelated));
  return { priority, general };
}

const PRIORITY_HEADER = "🚨 **Alerte prioritaire**";
const GENERAL_HEADER = "🗞️ **Infos marché**";

/** Fonction d'envoi d'un message vers une destination (salon ou MP). */
type Send = (message: MessageCreateOptions) => Promise<void>;

type Stream = "priority" | "general";

export class DiscordDispatcher implements NewsSink {
  constructor(
    private readonly client: Client,
    private readonly subscriptions: SubscriptionRepository,
    private readonly newsRepo: NewsRepository,
    private readonly policy: NotificationPolicy,
    private readonly logger: Logger,
  ) {}

  /** Les news restent en attente en base : rien n'est perdu ni renvoyé en double après un redémarrage. */
  async dispatch(now: Date): Promise<void> {
    if (isQuietAt(now, this.policy)) return;
    for (const settings of this.subscriptions.listActive()) {
      if (isPaused(settings, now.getTime())) continue;
      for (const stream of ["priority", "general"] as const) {
        try {
          await this.flush(stream, settings, now);
        } catch (error) {
          // Une destination en échec (permissions, MP fermés…) ne bloque pas les autres.
          this.logger.warn("Envoi Discord impossible", { scope: settings.scope, stream, error: errorMessage(error) });
        }
      }
    }
  }

  private async flush(stream: Stream, settings: SubscriptionSettings, now: Date): Promise<void> {
    const isPriority = stream === "priority";
    const lastSentAt = isPriority ? settings.lastPrioritySentAt : settings.lastGeneralSentAt;
    const markSent = () =>
      this.subscriptions.updateSettings(
        settings.scope,
        isPriority ? { lastPrioritySentAt: now.getTime() } : { lastGeneralSentAt: now.getTime() },
      );

    // 1. Nouvel abonnement : on part de maintenant, sans envoyer l'historique
    if (lastSentAt === null) {
      markSent();
      return;
    }
    if (!isDue(lastSentAt, isPriority ? this.policy.priorityIntervalMs : this.policy.generalIntervalMs, now)) return;

    // 2. News en attente depuis le dernier envoi (ou la fin de la pause)
    const pending = this.newsRepo.findFetchedBetween(Math.max(lastSentAt, settings.pausedUntil), now.getTime());
    const priorityIds = new Set(this.subscriptions.getInstruments(settings.scope));
    const { shown, hiddenCount } = limitItems(planDispatch(pending, settings, priorityIds)[stream], this.policy.maxPerSend);
    if (shown.length === 0) return;

    // 3. Envoi, puis validation : en cas d'échec, le cycle suivant réessaie
    const send = await this.resolveSender(stream, settings);
    if (!send) return;
    const roleId = isPriority ? settings.alertRoleId : null;
    const header = [
      isPriority ? PRIORITY_HEADER : GENERAL_HEADER,
      ...(roleId ? [`<@&${roleId}>`] : []),
      ...(hiddenCount > 0 ? [`(+ ${hiddenCount} non affichée${hiddenCount > 1 ? "s" : ""}, voir \`/news\`)`] : []),
    ].join(" ");
    await sendBatches(send, shown.map((item) => buildNewsEmbed(item, { priorityIds })), {
      header,
      roleIds: roleId ? [roleId] : [],
      silent: !isPriority && this.policy.generalSilent,
    });
    markSent();
  }

  /** @returns undefined si aucun salon n'est configuré pour ce flux. */
  private async resolveSender(stream: Stream, settings: SubscriptionSettings): Promise<Send | undefined> {
    if (settings.scope.kind === "dm") {
      const userId = settings.scope.id;
      return async (message) => {
        const result = await sendDm(this.client, userId, message);
        if (!result.ok) throw new Error(result.reason);
      };
    }
    // Serveur : le salon général sert de repli pour les alertes prioritaires
    const channelId =
      stream === "priority" ? (settings.priorityChannelId ?? settings.generalChannelId) : settings.generalChannelId;
    return channelId ? this.channelSender(channelId) : undefined;
  }

  private async channelSender(channelId: string): Promise<Send> {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel?.isSendable()) throw new Error(`Salon ${channelId} introuvable ou non accessible en écriture`);
    return async (message) => {
      await channel.send(message);
    };
  }
}

interface BatchOptions {
  readonly header: string;
  readonly roleIds: string[];
  readonly silent: boolean;
}

/** Découpe en messages conformes aux limites Discord ; seul le premier porte l'en-tête et peut notifier. */
async function sendBatches(send: Send, embeds: EmbedBuilder[], { header, roleIds, silent }: BatchOptions): Promise<void> {
  for (const [index, batch] of packEmbeds(embeds).entries()) {
    const isFirst = index === 0;
    await send({
      ...(isFirst ? { content: header } : {}),
      embeds: batch,
      allowedMentions: { roles: isFirst ? roleIds : [] },
      ...(silent || !isFirst ? { flags: MessageFlags.SuppressNotifications } : {}),
    });
  }
}
