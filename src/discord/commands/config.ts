import { ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, type GuildBasedChannel } from "discord.js";
import { instrumentLabel } from "../../config/instruments.js";
import { GENERAL_MODES, isGeneralMode, isPaused, type GeneralMode, type SubscriptionSettings } from "../../storage/subscriptionRepository.js";
import { baseCommand, ensureCanManage } from "./builder.js";
import { pauseLabel } from "./pause.js";
import type { SlashCommand } from "./types.js";

const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement] as const;
const REQUIRED_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
];
const SERVER_ONLY = new Set(["salon-prioritaire", "salon-general", "role-alerte"]);

const MODE_LABELS: Readonly<Record<GeneralMode, string>> = {
  off: "Désactivé (uniquement les instruments prioritaires)",
  marche: "News de marché et macro",
  tout: "Toutes les news des sources",
};

const data = baseCommand("config", "Configurer ce que le bot t'envoie")
  .addSubcommand((sub) =>
    sub
      .setName("mode-general")
      .setDescription("Quelles news envoyer en plus de tes instruments prioritaires")
      .addStringOption((opt) =>
        opt
          .setName("mode")
          .setDescription("Filtre des news générales")
          .setRequired(true)
          .addChoices(...GENERAL_MODES.map((mode) => ({ name: MODE_LABELS[mode], value: mode }))),
      ),
  )
  .addSubcommand((sub) => sub.setName("voir").setDescription("Afficher la configuration actuelle"))
  .addSubcommand((sub) =>
    sub
      .setName("salon-prioritaire")
      .setDescription("[Serveur] Salon des alertes sur les instruments prioritaires")
      .addChannelOption((opt) =>
        opt.setName("salon").setDescription("Salon texte").setRequired(true).addChannelTypes(...TEXT_CHANNEL_TYPES),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("salon-general")
      .setDescription("[Serveur] Salon des informations générales de marché")
      .addChannelOption((opt) =>
        opt.setName("salon").setDescription("Salon texte").setRequired(true).addChannelTypes(...TEXT_CHANNEL_TYPES),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("role-alerte")
      .setDescription("[Serveur] Rôle mentionné sur les alertes prioritaires (vide pour retirer)")
      .addRoleOption((opt) => opt.setName("role").setDescription("Rôle à mentionner").setRequired(false)),
  );

export const configCommand: SlashCommand = {
  data,
  async execute(interaction, { subscriptions }, scope) {
    const subcommand = interaction.options.getSubcommand(true);
    const reply = (content: string) =>
      interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    if (subcommand !== "voir" && !(await ensureCanManage(interaction, scope))) return;
    if (scope.kind === "dm" && SERVER_ONLY.has(subcommand)) {
      await reply("ℹ️ Option réservée aux serveurs. En MP, tout arrive dans ta conversation avec le bot (`/mp activer`).");
      return;
    }

    switch (subcommand) {
      case "mode-general": {
        const mode = interaction.options.getString("mode", true);
        if (!isGeneralMode(mode)) {
          await reply(`Mode inconnu : ${mode}`);
          return;
        }
        subscriptions.updateSettings(scope, { generalMode: mode });
        await reply(`✅ News générales : ${MODE_LABELS[mode]}.`);
        return;
      }
      case "salon-prioritaire":
      case "salon-general": {
        if (!interaction.inCachedGuild()) {
          await reply("ℹ️ Invite d'abord le bot sur ce serveur pour y configurer des salons.");
          return;
        }
        const isPriority = subcommand === "salon-prioritaire";
        const channel = interaction.options.getChannel("salon", true, [...TEXT_CHANNEL_TYPES]);
        subscriptions.updateSettings(scope, isPriority ? { priorityChannelId: channel.id } : { generalChannelId: channel.id });
        await reply(
          `✅ Salon ${isPriority ? "prioritaire" : "général"} : ${channel}.${permissionWarning(channel, interaction.client.user.id)}`,
        );
        return;
      }
      case "role-alerte": {
        const role = interaction.options.getRole("role");
        subscriptions.updateSettings(scope, { alertRoleId: role?.id ?? null });
        await reply(role ? `✅ Le rôle ${role} sera mentionné sur les alertes prioritaires.` : "✅ Plus aucun rôle mentionné.");
        return;
      }
      case "voir": {
        const settings = subscriptions.getSettings(scope);
        const instruments = subscriptions.getInstruments(scope).map(instrumentLabel).join(", ") || "—";
        const channel = (id: string | null) => (id ? `<#${id}>` : "—");
        const embed = new EmbedBuilder().setTitle(scope.kind === "dm" ? "Ta configuration (MP)" : "Configuration du serveur");

        if (scope.kind === "dm") {
          embed.addFields({ name: "Envoi en MP", value: dmStatus(settings) });
        } else {
          embed.addFields(
            {
              name: "Salon prioritaire",
              value: settings.priorityChannelId
                ? channel(settings.priorityChannelId)
                : `— (repli : ${channel(settings.generalChannelId)})`,
            },
            { name: "Salon général", value: channel(settings.generalChannelId) },
            { name: "Rôle d'alerte", value: settings.alertRoleId ? `<@&${settings.alertRoleId}>` : "—" },
          );
        }
        embed.addFields(
          { name: "News générales", value: MODE_LABELS[settings.generalMode] },
          { name: "Instruments prioritaires", value: instruments },
        );
        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        return;
      }
      default:
        await reply("Sous-commande inconnue.");
    }
  },
};

function dmStatus(settings: SubscriptionSettings): string {
  if (!settings.dmEnabled) return "❌ Désactivé (`/mp activer`)";
  return isPaused(settings) ? `🔕 En pause ${pauseLabel(settings.pausedUntil)}` : "✅ Activé";
}

/** Prévient tout de suite si le bot ne pourra pas écrire dans le salon choisi. */
function permissionWarning(channel: GuildBasedChannel, botUserId: string): string {
  const permissions = channel.permissionsFor(botUserId);
  if (permissions?.has(REQUIRED_PERMISSIONS)) return "";
  return "\n⚠️ Il me manque des permissions dans ce salon (Voir le salon, Envoyer des messages, Intégrer des liens).";
}
