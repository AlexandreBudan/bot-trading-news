import { EmbedBuilder, MessageFlags } from "discord.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const data = baseCommand("aide", "Comment utiliser le bot");

export const aideCommand: SlashCommand = {
  data,
  async execute(interaction) {
    const embed = new EmbedBuilder().setTitle("📰 Bot Trading News — aide").addFields(
      {
        name: "1. Recevoir les news en MP",
        value: [
          "`/pause` (option `heures`) · `/reprendre` — couper et remettre les notifications",
          "`/mp activer` · `/mp desactiver` · `/mp test`",
        ].join("\n"),
      },
      {
        name: "2. Choisir tes priorités",
        value: [
          "`/indices ajouter` · `/indices retirer` · `/indices liste` · `/indices catalogue`",
          "Chaque instrument prioritaire active aussi une recherche Google News dédiée.",
        ].join("\n"),
      },
      {
        name: "3. Régler le flux",
        value: [
          "`/config mode-general` — news générales : off / marché et macro / tout",
          "`/config voir` — configuration actuelle",
          "_Sur un serveur : `/config salon-prioritaire`, `salon-general`, `role-alerte`._",
        ].join("\n"),
      },
      {
        name: "4. Consulter",
        value: [
          "`/news` — dernières news (filtre instrument, pré-ouverture)",
          "`/briefing` — biais des news pré-ouverture par instrument",
          "`/statut` — santé des sources de news",
        ].join("\n"),
      },
      {
        name: "Légende",
        value: "🚨 alerte prioritaire · 🔔 pré-ouverture · 🟢 haussier · 🔴 baissier · ⚪ neutre · ⭐ instrument prioritaire · (API) biais fourni par l'API",
      },
    );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
