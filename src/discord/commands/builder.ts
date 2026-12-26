import {
  ApplicationIntegrationType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { Scope } from "../../storage/subscriptionRepository.js";

/**
 * Point de départ commun à toutes les commandes : utilisables en MP avec le bot,
 * dans les conversations privées (appli installée sur le compte) et sur un serveur.
 *
 * On n'utilise pas `setDefaultMemberPermissions` : Discord ne documente pas son effet en MP
 * pour une appli installée sur un compte. Les droits sont vérifiés dans le code (`ensureCanManage`).
 */
export function baseCommand(name: string, description: string) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setIntegrationTypes(ApplicationIntegrationType.UserInstall, ApplicationIntegrationType.GuildInstall)
    .setContexts(InteractionContextType.BotDM, InteractionContextType.PrivateChannel, InteractionContextType.Guild);
}

/**
 * En MP, l'utilisateur gère ses propres réglages. Sur un serveur, seuls les membres
 * ayant « Gérer le serveur » peuvent modifier la configuration du serveur.
 * @returns false (et répond à l'utilisateur) si l'action est refusée.
 */
export async function ensureCanManage(interaction: ChatInputCommandInteraction, scope: Scope): Promise<boolean> {
  if (scope.kind === "dm" || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  await interaction.reply({
    content: "⛔ Il faut la permission « Gérer le serveur » pour modifier la configuration de ce serveur.",
    flags: MessageFlags.Ephemeral,
  });
  return false;
}
