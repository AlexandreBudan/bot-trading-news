import { EmbedBuilder, MessageFlags, time, TimestampStyles } from "discord.js";
import type { SourceStatus } from "../../services/sourceScheduler.js";
import { truncate } from "../../domain/text.js";
import { EMBED_LIMITS } from "../embeds.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const data = baseCommand("statut", "État des sources de news (dernier succès, erreurs, prochain appel)");

export const statutCommand: SlashCommand = {
  data,
  async execute(interaction, { sourceStatus }) {
    const statuses = [...sourceStatus()].sort((a, b) => a.id.localeCompare(b.id));
    if (statuses.length === 0) {
      await interaction.reply({ content: "⏳ Aucune collecte effectuée pour l'instant.", flags: MessageFlags.Ephemeral });
      return;
    }

    const healthy = statuses.filter((status) => status.consecutiveFailures === 0).length;
    const lines = statuses.map(formatStatus);
    const embed = new EmbedBuilder()
      .setTitle(`🩺 Sources : ${healthy}/${statuses.length} opérationnelles`)
      .setColor(healthy === statuses.length ? 0x2ecc71 : healthy > 0 ? 0xf1c40f : 0xe74c3c)
      .setDescription(truncate(lines.join("\n"), EMBED_LIMITS.description));
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};

function formatStatus(status: SourceStatus): string {
  const icon = status.consecutiveFailures === 0 ? "✅" : status.lastSuccessAt ? "⚠️" : "❌";
  const every = `toutes les ${Math.round(status.intervalMs / 60_000) || 1} min`;
  const last = status.lastSuccessAt
    ? `OK ${time(status.lastSuccessAt, TimestampStyles.RelativeTime)} (${status.lastItemCount ?? 0} items)`
    : "jamais OK";
  const error = status.lastError ? `\n  ↳ ${truncate(status.lastError, 120)}` : "";
  return `${icon} \`${status.id}\` — ${last}, ${every}, prochain ${time(status.nextRunAt, TimestampStyles.RelativeTime)}${error}`;
}
