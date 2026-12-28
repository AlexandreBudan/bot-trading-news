import { EmbedBuilder, Team, type Client } from "discord.js";
import { instrumentLabel } from "../config/instruments.js";
import type { AppStateRepository } from "../storage/appStateRepository.js";
import type { Scope, SubscriptionRepository } from "../storage/subscriptionRepository.js";
import { errorMessage, type Logger } from "../utils/logger.js";
import { sendDm } from "./dm.js";

const DONE_KEY = "owner_dm_setup";

/**
 * Premier démarrage : active les MP du propriétaire de l'appli (+ OWNER_INSTRUMENTS) sans passer par /mp activer.
 * Une seule fois (drapeau en base) pour respecter un /mp desactiver ultérieur ; retenté au prochain démarrage si le MP échoue.
 */
export async function setupOwnerDm(
  client: Client<true>,
  subscriptions: SubscriptionRepository,
  state: AppStateRepository,
  instrumentIds: readonly string[],
  logger: Logger,
): Promise<void> {
  if (state.get(DONE_KEY)) return;
  try {
    await client.application.fetch();
    const owner = client.application.owner;
    if (!owner || owner instanceof Team) {
      logger.warn("Propriétaire de l'appli introuvable (ou équipe) : utilise /mp activer");
      return;
    }

    const scope: Scope = { kind: "dm", id: owner.id };
    for (const id of instrumentIds) subscriptions.addInstrument(scope, id);
    const instruments = subscriptions.getInstruments(scope);

    const welcome = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle("📰 News activées en MP")
      .setDescription(
        [
          "Je t'enverrai les news ici, automatiquement.",
          instruments.length
            ? `⭐ Instruments prioritaires : ${instruments.map(instrumentLabel).join(", ")}`
            : "Aucun instrument prioritaire : ajoute-en avec `/indices ajouter`.",
          "Réglages : `/config voir` · Pause : `/pause` puis `/reprendre`.",
        ].join("\n"),
      );
    const result = await sendDm(client, owner.id, { embeds: [welcome] });
    if (!result.ok) {
      logger.warn("MP automatique impossible : invite le bot sur un serveur perso (lien ci-dessous), puis redémarre le bot", {
        reason: result.reason,
        invite: `https://discord.com/oauth2/authorize?client_id=${client.application.id}&scope=bot+applications.commands&permissions=19456`,
      });
      return;
    }

    subscriptions.updateSettings(scope, { dmEnabled: true });
    state.set(DONE_KEY, owner.id);
    logger.info("MP activés pour le propriétaire de l'appli", { user: owner.tag, instruments });
  } catch (error) {
    logger.error("Activation automatique des MP impossible", { error: errorMessage(error) });
  }
}
