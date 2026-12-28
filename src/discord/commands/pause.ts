import { MessageFlags, time, TimestampStyles } from "discord.js";
import { isPaused, PAUSE_INDEFINITE, type Scope } from "../../storage/subscriptionRepository.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const MAX_PAUSE_HOURS = 168;

/** Texte partagé par /pause et /config voir. */
export function pauseLabel(pausedUntil: number): string {
  return pausedUntil === PAUSE_INDEFINITE
    ? "jusqu'à `/reprendre`"
    : `jusqu'au ${time(new Date(pausedUntil), TimestampStyles.ShortDateTime)}`;
}

// Comme /mp, ces commandes agissent toujours sur les MP, même tapées sur un serveur.
const personalScope = (userId: string): Scope => ({ kind: "dm", id: userId });

export const pauseCommand: SlashCommand = {
  data: baseCommand("pause", "Couper les notifications en MP").addIntegerOption((opt) =>
    opt
      .setName("heures")
      .setDescription("Reprise automatique après N heures (vide : jusqu'à /reprendre)")
      .setMinValue(1)
      .setMaxValue(MAX_PAUSE_HOURS),
  ),
  async execute(interaction, { subscriptions }) {
    const hours = interaction.options.getInteger("heures");
    const pausedUntil = hours === null ? PAUSE_INDEFINITE : Date.now() + hours * 3_600_000;
    subscriptions.updateSettings(personalScope(interaction.user.id), { pausedUntil });
    await interaction.reply({
      content: `🔕 Notifications en pause ${pauseLabel(pausedUntil)}. \`/news\` et \`/briefing\` restent disponibles.`,
      flags: MessageFlags.Ephemeral,
    });
  },
};

export const reprendreCommand: SlashCommand = {
  data: baseCommand("reprendre", "Remettre les notifications en MP"),
  async execute(interaction, { subscriptions }) {
    const scope = personalScope(interaction.user.id);
    const settings = subscriptions.getSettings(scope);
    const now = Date.now();
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (!settings.dmEnabled) {
      await reply("ℹ️ Les MP ne sont pas activés : lance `/mp activer`.");
      return;
    }
    if (!isPaused(settings, now)) {
      await reply("ℹ️ Les notifications sont déjà actives.");
      return;
    }
    // "now" et non 0 : cette date sert aussi de point de départ, les news de la pause ne sont pas rattrapées.
    subscriptions.updateSettings(scope, { pausedUntil: now });
    await reply("🔔 Notifications réactivées. Les news parues pendant la pause sont dans `/news`.");
  },
};
