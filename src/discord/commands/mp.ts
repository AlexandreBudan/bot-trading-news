import { EmbedBuilder, MessageFlags } from "discord.js";
import type { Scope } from "../../storage/subscriptionRepository.js";
import { sendDm } from "../dm.js";
import { baseCommand } from "./builder.js";
import type { SlashCommand } from "./types.js";

const data = baseCommand("mp", "Recevoir les news en message privé")
  .addSubcommand((sub) => sub.setName("activer").setDescription("Recevoir les news en MP (envoie un message de test)"))
  .addSubcommand((sub) => sub.setName("desactiver").setDescription("Ne plus recevoir les news en MP"))
  .addSubcommand((sub) => sub.setName("test").setDescription("Vérifier que le bot peut t'écrire en MP"));

const FALLBACK_HELP = [
  "Discord bloque parfois les MP spontanés d'un bot qui ne partage aucun serveur avec toi.",
  "Solution : crée un serveur perso vide, invite le bot dedans (lien dans le README), puis relance `/mp activer`.",
  "Vérifie aussi que tes MP ne sont pas désactivés dans tes paramètres de confidentialité.",
].join("\n");

export const mpCommand: SlashCommand = {
  data,
  async execute(interaction, { subscriptions }) {
    // Les MP sont toujours personnels, même si la commande est tapée sur un serveur.
    const personal: Scope = { kind: "dm", id: interaction.user.id };
    const subcommand = interaction.options.getSubcommand(true);

    if (subcommand === "desactiver") {
      subscriptions.updateSettings(personal, { dmEnabled: false });
      await interaction.reply({ content: "🔕 Tu ne recevras plus de news en MP.", flags: MessageFlags.Ephemeral });
      return;
    }

    // L'envoi d'un vrai MP (hors réponse à la commande) est le seul test fiable de la contrainte Discord.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const welcome = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle(subcommand === "activer" ? "📰 News activées en MP" : "✅ Test réussi")
      .setDescription(
        "Je peux t'écrire ici. Les news de tes instruments prioritaires (`/indices ajouter`) arriveront dans cette conversation, " +
          "ainsi que les news générales selon `/config mode-general`.",
      );
    const result = await sendDm(interaction.client, interaction.user.id, { embeds: [welcome] });

    if (!result.ok) {
      await interaction.editReply(`❌ ${result.reason}\n\n${FALLBACK_HELP}`);
      return;
    }
    if (subcommand === "activer") {
      // Repart de zéro : ni pause résiduelle, ni rattrapage des news parues pendant la désactivation.
      subscriptions.updateSettings(personal, {
        dmEnabled: true,
        pausedUntil: 0,
        lastPrioritySentAt: null,
        lastGeneralSentAt: null,
      });
      await interaction.editReply("✅ MP activés : je viens de t'envoyer un message de bienvenue.");
      return;
    }
    await interaction.editReply("✅ Le bot peut t'écrire en MP.");
  },
};
