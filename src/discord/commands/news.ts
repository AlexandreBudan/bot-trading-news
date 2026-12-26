import { instrumentLabel } from "../../config/instruments.js";
import { buildNewsEmbed, packEmbeds } from "../embeds.js";
import { instrumentChoices } from "./choices.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const LOOKBACK_HOURS = 24;

const data = baseCommand("news", "Afficher les dernières news enregistrées")
  .addStringOption((opt) =>
    opt.setName("instrument").setDescription("Filtrer sur un instrument").addChoices(...instrumentChoices()),
  )
  .addIntegerOption((opt) => opt.setName("nombre").setDescription("Nombre de news (1-10)").setMinValue(1).setMaxValue(10))
  .addBooleanOption((opt) => opt.setName("pre-ouverture").setDescription("Uniquement les news de pré-ouverture"));

export const newsCommand: SlashCommand = {
  data,
  async execute(interaction, { newsRepo, subscriptions }, scope) {
    const instrumentId = interaction.options.getString("instrument");
    const limit = interaction.options.getInteger("nombre") ?? 5;
    const premarketOnly = interaction.options.getBoolean("pre-ouverture") ?? false;

    const items = newsRepo.findRecent({
      since: new Date(Date.now() - LOOKBACK_HOURS * 3_600_000),
      limit,
      instrumentIds: instrumentId ? [instrumentId] : [],
      premarketOnly,
    });

    if (items.length === 0) {
      const scope = instrumentId ? ` pour ${instrumentLabel(instrumentId)}` : "";
      await interaction.reply({ content: `Aucune news${scope} sur les ${LOOKBACK_HOURS} dernières heures.` });
      return;
    }

    const priorityIds = new Set(subscriptions.getInstruments(scope));
    const [first = [], ...rest] = packEmbeds(items.map((item) => buildNewsEmbed(item, { priorityIds })));
    await interaction.reply({ embeds: first });
    for (const embeds of rest) await interaction.followUp({ embeds });
  },
};
