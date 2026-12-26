import { EmbedBuilder } from "discord.js";
import { truncate } from "../../domain/text.js";
import type { NewsItem } from "../../domain/types.js";
import { biasSummary, DISCLAIMER, EMBED_LIMITS, instrumentTitle, newsLine } from "../embeds.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const HEADLINES_PER_INSTRUMENT = 4;
const MAX_FIELDS = 10;
/** Part des 6000 caractères d'un message réservée aux champs (titre, description et footer à part). */
const FIELDS_CHAR_BUDGET = 5000;
/** Sans instrument prioritaire, le briefing porte sur les indices US (le cas d'usage principal). */
const DEFAULT_INSTRUMENTS = ["US100", "US500", "US30"];

const data = baseCommand("briefing", "Synthèse pré-ouverture : biais des news par instrument prioritaire")
  .addIntegerOption((opt) =>
    opt.setName("heures").setDescription("Fenêtre analysée en heures (défaut : 12)").setMinValue(1).setMaxValue(24),
  )
  .addBooleanOption((opt) =>
    opt.setName("toutes-news").setDescription("Inclure aussi les news qui ne sont pas de pré-ouverture"),
  );

export const briefingCommand: SlashCommand = {
  data,
  async execute(interaction, { newsRepo, subscriptions, env }, scope) {
    const hours = interaction.options.getInteger("heures") ?? 12;
    const premarketOnly = !(interaction.options.getBoolean("toutes-news") ?? false);
    const configured = subscriptions.getInstruments(scope);
    const instrumentIds = configured.length > 0 ? configured : DEFAULT_INSTRUMENTS;

    const items = newsRepo.findRecent({
      since: new Date(Date.now() - hours * 3_600_000),
      limit: 300,
      instrumentIds,
      premarketOnly,
    });

    const embed = new EmbedBuilder()
      .setTitle(`📊 Briefing ${premarketOnly ? "pré-ouverture" : "marché"} — ${formatNow(env.TIMEZONE)}`)
      .setDescription(
        `${items.length} news analysées sur les ${hours} dernières heures.` +
          (configured.length === 0 ? "\n_Aucun instrument prioritaire : indices US par défaut (`/indices ajouter`)._" : ""),
      )
      .setFooter({ text: DISCLAIMER });

    const shown = instrumentIds.slice(0, MAX_FIELDS);
    const budgetPerField = Math.min(EMBED_LIMITS.fieldValue, Math.floor(FIELDS_CHAR_BUDGET / shown.length) - 40);
    for (const id of shown) {
      const related = items.filter((item) => item.instruments.includes(id));
      embed.addFields({ name: instrumentTitle(id), value: fieldValue(related, budgetPerField) });
    }

    await interaction.reply({ embeds: [embed] });
  },
};

/**
 * Synthèse + titres, sans dépasser le budget. On ajoute des lignes entières plutôt que
 * de tronquer, pour ne jamais casser un lien Markdown.
 */
function fieldValue(items: readonly NewsItem[], budget: number): string {
  if (items.length === 0) return "Aucune news sur la période.";
  const lines = [biasSummary(items)];
  let length = lines[0]?.length ?? 0;

  for (const item of items.slice(0, HEADLINES_PER_INSTRUMENT)) {
    const line = newsLine(item, 90);
    if (length + line.length + 1 > budget) break;
    lines.push(line);
    length += line.length + 1;
  }
  return truncate(lines.join("\n"), EMBED_LIMITS.fieldValue);
}

function formatNow(timeZone: string): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date());
}
