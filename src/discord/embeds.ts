import { EmbedBuilder } from "discord.js";
import { findInstrument, instrumentLabel } from "../config/instruments.js";
import { truncate } from "../domain/text.js";
import type { Bias, NewsItem } from "../domain/types.js";

/** Limites Discord : https://discord.com/developers/docs/resources/message#embed-object-embed-limits */
export const EMBED_LIMITS = {
  title: 256,
  description: 4096,
  fieldValue: 1024,
  embedsPerMessage: 10,
  /** Total cumulé de tous les embeds d'un même message. */
  charsPerMessage: 6000,
} as const;

const BIAS_STYLE: Readonly<Record<Bias, { label: string; color: number }>> = {
  bullish: { label: "🟢 Haussier", color: 0x2ecc71 },
  bearish: { label: "🔴 Baissier", color: 0xe74c3c },
  neutral: { label: "⚪ Neutre", color: 0x95a5a6 },
};

const SUMMARY_MAX_LENGTH = 350;
export const DISCLAIMER = "Biais estimé automatiquement (titre, ou API si indiqué) · pas un conseil d'investissement";

export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function biasLabel(bias: Bias): string {
  return BIAS_STYLE[bias].label;
}

export interface NewsEmbedOptions {
  /** Instruments prioritaires du serveur : mis en gras dans l'embed. */
  readonly priorityIds?: ReadonlySet<string>;
}

export function buildNewsEmbed(item: NewsItem, { priorityIds = new Set() }: NewsEmbedOptions = {}): EmbedBuilder {
  const style = BIAS_STYLE[item.bias];
  const instruments =
    item.instruments.length > 0
      ? item.instruments.map((id) => (priorityIds.has(id) ? `**${id}** ⭐` : id)).join(" · ")
      : "Marché général";

  const embed = new EmbedBuilder()
    .setColor(style.color)
    .setTitle(truncate(item.title, EMBED_LIMITS.title))
    .addFields(
      { name: "Instruments", value: truncate(instruments, EMBED_LIMITS.fieldValue), inline: true },
      { name: "Biais", value: item.biasSource === "provider" ? `${style.label} (API)` : style.label, inline: true },
      { name: "Source", value: truncate(item.sourceName, EMBED_LIMITS.fieldValue), inline: true },
    )
    .setTimestamp(item.publishedAt)
    .setFooter({ text: DISCLAIMER });

  // discord.js lève une erreur sur une URL invalide : une seule news mal formée ne doit pas bloquer l'envoi.
  if (isHttpUrl(item.url)) embed.setURL(item.url);
  if (item.summary) embed.setDescription(truncate(item.summary, SUMMARY_MAX_LENGTH));
  if (item.isPremarket) embed.setAuthor({ name: "🔔 Pré-ouverture" });
  return embed;
}

/** Une ligne compacte pour les listes (briefing) : "🟢 [Titre](url) — Source". */
export function newsLine(item: NewsItem, maxTitleLength = 110): string {
  const title = truncate(item.title, maxTitleLength).replace(/[[\]]/g, "");
  const emoji = BIAS_STYLE[item.bias].label.split(" ")[0];
  const link = isHttpUrl(item.url) ? `[${title}](${item.url})` : title;
  return `${emoji} ${link} — ${item.sourceName}`;
}

/** Synthèse du biais d'un ensemble de news. */
export function biasSummary(items: readonly NewsItem[]): string {
  const counts = { bullish: 0, bearish: 0, neutral: 0 };
  for (const item of items) counts[item.bias]++;

  const trend =
    counts.bullish > counts.bearish ? "tendance **haussière**"
    : counts.bearish > counts.bullish ? "tendance **baissière**"
    : "tendance **indécise**";
  return `🟢 ${counts.bullish} · 🔴 ${counts.bearish} · ⚪ ${counts.neutral} → ${trend}`;
}

export function instrumentTitle(id: string): string {
  const instrument = findInstrument(id);
  return instrument ? `${instrument.id} — ${instrument.label}` : instrumentLabel(id);
}

/** Nombre de caractères comptés par Discord pour un embed. */
export function embedLength(embed: EmbedBuilder): number {
  const { title = "", description = "", footer, author, fields = [] } = embed.data;
  return (
    title.length +
    description.length +
    (footer?.text.length ?? 0) +
    (author?.name.length ?? 0) +
    fields.reduce((total, field) => total + field.name.length + field.value.length, 0)
  );
}

/**
 * Regroupe les embeds en messages qui respectent les deux limites Discord :
 * 10 embeds et 6000 caractères cumulés par message.
 */
export function packEmbeds(embeds: readonly EmbedBuilder[]): EmbedBuilder[][] {
  const messages: EmbedBuilder[][] = [];
  let current: EmbedBuilder[] = [];
  let currentLength = 0;

  for (const embed of embeds) {
    const length = embedLength(embed);
    const isFull =
      current.length >= EMBED_LIMITS.embedsPerMessage || currentLength + length > EMBED_LIMITS.charsPerMessage;
    if (current.length > 0 && isFull) {
      messages.push(current);
      current = [];
      currentLength = 0;
    }
    current.push(embed);
    currentLength += length;
  }
  if (current.length > 0) messages.push(current);
  return messages;
}
