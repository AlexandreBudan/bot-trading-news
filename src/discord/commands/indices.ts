import { EmbedBuilder, MessageFlags } from "discord.js";
import { findInstrument, INSTRUMENTS, instrumentLabel } from "../../config/instruments.js";
import type { Scope, SubscriptionSettings } from "../../storage/subscriptionRepository.js";
import { baseCommand, ensureCanManage } from "./builder.js";
import { instrumentChoices } from "./choices.js";
import type { SlashCommand } from "./types.js";

const data = baseCommand("indices", "Gérer tes indices / actifs prioritaires")
  .addSubcommand((sub) =>
    sub
      .setName("ajouter")
      .setDescription("Ajouter un instrument prioritaire (alertes mises en avant)")
      .addStringOption((opt) =>
        opt.setName("instrument").setDescription("Instrument à suivre").setRequired(true).addChoices(...instrumentChoices()),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("retirer")
      .setDescription("Retirer un instrument prioritaire")
      .addStringOption((opt) =>
        opt.setName("instrument").setDescription("Instrument à retirer").setRequired(true).addChoices(...instrumentChoices()),
      ),
  )
  .addSubcommand((sub) => sub.setName("liste").setDescription("Voir tes instruments prioritaires"))
  .addSubcommand((sub) => sub.setName("catalogue").setDescription("Voir tous les instruments disponibles"));

export const indicesCommand: SlashCommand = {
  data,
  async execute(interaction, { subscriptions }, scope) {
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
    const subcommand = interaction.options.getSubcommand(true);
    const isReadOnly = subcommand === "liste" || subcommand === "catalogue";
    if (!isReadOnly && !(await ensureCanManage(interaction, scope))) return;

    switch (subcommand) {
      case "ajouter": {
        const id = interaction.options.getString("instrument", true);
        if (!findInstrument(id)) {
          await reply(`Instrument inconnu : ${id}`);
          return;
        }
        const added = subscriptions.addInstrument(scope, id);
        const message = added ? `✅ **${instrumentLabel(id)}** ajouté aux priorités.` : `ℹ️ ${instrumentLabel(id)} est déjà prioritaire.`;
        await reply(message + deliveryHint(scope, subscriptions.getSettings(scope)));
        return;
      }
      case "retirer": {
        const id = interaction.options.getString("instrument", true);
        const removed = subscriptions.removeInstrument(scope, id);
        await reply(removed ? `🗑️ ${instrumentLabel(id)} retiré des priorités.` : `ℹ️ ${instrumentLabel(id)} n'était pas prioritaire.`);
        return;
      }
      case "liste": {
        const ids = subscriptions.getInstruments(scope);
        await reply(
          ids.length > 0
            ? `⭐ Instruments prioritaires : ${ids.map((id) => `**${instrumentLabel(id)}**`).join(", ")}`
            : "Aucun instrument prioritaire. Ajoute-en avec `/indices ajouter`.",
        );
        return;
      }
      case "catalogue": {
        const priorities = new Set(subscriptions.getInstruments(scope));
        const lines = INSTRUMENTS.map(
          (instrument) => `${priorities.has(instrument.id) ? "⭐" : "▫️"} \`${instrument.id}\` — ${instrument.label}`,
        );
        const embed = new EmbedBuilder()
          .setTitle("Instruments disponibles")
          .setDescription(lines.join("\n"))
          .setFooter({ text: "⭐ = prioritaire" });
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        return;
      }
      default:
        await reply("Sous-commande inconnue.");
    }
  },
};

/** Rappelle comment recevoir les alertes si rien n'est encore branché. */
function deliveryHint(scope: Scope, settings: SubscriptionSettings): string {
  if (scope.kind === "dm") return settings.dmEnabled ? "" : "\n⚠️ Les MP ne sont pas activés : lance `/mp activer`.";
  return settings.priorityChannelId || settings.generalChannelId
    ? ""
    : "\n⚠️ Aucun salon configuré : lance `/config salon-prioritaire`.";
}
