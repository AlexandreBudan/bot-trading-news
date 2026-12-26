import type { Client, EmbedBuilder, MessageCreateOptions } from "discord.js";
import { sendDm } from "../discord/dm.js";
import { buildNewsEmbed, packEmbeds } from "../discord/embeds.js";
import type { NewsItem } from "../domain/types.js";
import type { SubscriptionRepository, SubscriptionSettings } from "../storage/subscriptionRepository.js";
import { errorMessage, type Logger } from "../utils/logger.js";
import type { NewsSink } from "./newsPoller.js";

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

/** Fonction d'envoi d'un message vers une destination (salon ou MP). */
type Send = (message: MessageCreateOptions) => Promise<void>;

export class DiscordDispatcher implements NewsSink {
  constructor(
    private readonly client: Client,
    private readonly subscriptions: SubscriptionRepository,
    private readonly logger: Logger,
  ) {}

  async dispatch(items: readonly NewsItem[]): Promise<void> {
    for (const settings of this.subscriptions.listActive()) {
      try {
        await this.dispatchTo(settings, items);
      } catch (error) {
        // Une destination en échec (permissions, MP fermés…) ne bloque pas les autres.
        this.logger.warn("Envoi Discord impossible", { scope: settings.scope, error: errorMessage(error) });
      }
    }
  }

  private async dispatchTo(settings: SubscriptionSettings, items: readonly NewsItem[]): Promise<void> {
    const priorityIds = new Set(this.subscriptions.getInstruments(settings.scope));
    const plan = planDispatch(items, settings, priorityIds);
    const toEmbeds = (list: readonly NewsItem[]) => list.map((item) => buildNewsEmbed(item, { priorityIds }));

    // 1. MP : tout arrive dans la conversation privée, priorités en premier
    if (settings.scope.kind === "dm") {
      const userId = settings.scope.id;
      const send: Send = async (message) => {
        const result = await sendDm(this.client, userId, message);
        if (!result.ok) throw new Error(result.reason);
      };
      await sendBatches(send, toEmbeds(plan.priority), PRIORITY_HEADER);
      await sendBatches(send, toEmbeds(plan.general));
      return;
    }

    // 2. Serveur : salon prioritaire (ou général en repli) + salon général
    const priorityChannelId = settings.priorityChannelId ?? settings.generalChannelId;
    if (priorityChannelId && plan.priority.length > 0) {
      const role = settings.alertRoleId;
      await sendBatches(
        await this.channelSender(priorityChannelId),
        toEmbeds(plan.priority),
        role ? `${PRIORITY_HEADER} <@&${role}>` : PRIORITY_HEADER,
        role ? [role] : [],
      );
    }
    if (settings.generalChannelId && plan.general.length > 0) {
      await sendBatches(await this.channelSender(settings.generalChannelId), toEmbeds(plan.general));
    }
  }

  private async channelSender(channelId: string): Promise<Send> {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel?.isSendable()) throw new Error(`Salon ${channelId} introuvable ou non accessible en écriture`);
    return async (message) => {
      await channel.send(message);
    };
  }
}

/** Découpe en messages conformes aux limites Discord ; l'en-tête n'est mis que sur le premier. */
async function sendBatches(send: Send, embeds: EmbedBuilder[], header?: string, roleIds: string[] = []): Promise<void> {
  for (const [index, batch] of packEmbeds(embeds).entries()) {
    const withHeader = index === 0 && header !== undefined;
    await send({
      ...(withHeader ? { content: header } : {}),
      embeds: batch,
      allowedMentions: { roles: withHeader ? roleIds : [] },
    });
  }
}
