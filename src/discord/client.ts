import { Client, Events, GatewayIntentBits, MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import { errorMessage, type Logger } from "../utils/logger.js";
import { COMMANDS, COMMANDS_BY_NAME } from "./commands/index.js";
import type { CommandContext } from "./commands/types.js";
import type { Scope } from "../storage/subscriptionRepository.js";

export interface DiscordBotOptions {
  readonly token: string;
  readonly context: CommandContext;
  readonly logger: Logger;
  readonly onReady: (client: Client<true>) => void;
}

/**
 * Seul l'intent `Guilds` est nécessaire : le bot ne lit aucun message,
 * il ne fait que publier (salons ou MP) et répondre aux commandes slash.
 */
export async function startDiscordBot({ token, context, logger, onReady }: DiscordBotOptions): Promise<Client> {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  client.once(Events.ClientReady, async (readyClient) => {
    logger.info("Connecté à Discord", { user: readyClient.user.tag, guilds: readyClient.guilds.cache.size });
    try {
      // Global obligatoire : une commande enregistrée sur un seul serveur n'apparaît pas en MP.
      await readyClient.application.commands.set(COMMANDS.map((command) => command.data.toJSON()));
      logger.info("Commandes enregistrées (globales)", { count: COMMANDS.length });
    } catch (error) {
      logger.error("Enregistrement des commandes impossible", { error: errorMessage(error) });
    }
    onReady(readyClient);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    await handleCommand(interaction, context, logger);
  });

  client.on(Events.Error, (error) => logger.error("Erreur du client Discord", { error: errorMessage(error) }));

  await client.login(token);
  return client;
}

async function handleCommand(
  interaction: ChatInputCommandInteraction,
  context: CommandContext,
  logger: Logger,
): Promise<void> {
  const command = COMMANDS_BY_NAME.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction, context, resolveScope(interaction));
  } catch (error) {
    logger.error("Échec de commande", { command: interaction.commandName, guild: interaction.guildId, error: errorMessage(error) });
    const reply = { content: "❌ Une erreur est survenue, réessaie dans un instant.", flags: MessageFlags.Ephemeral } as const;
    try {
      if (interaction.replied || interaction.deferred) await interaction.followUp(reply);
      else await interaction.reply(reply);
    } catch {
      // Interaction expirée : rien de plus à faire.
    }
  }
}

/**
 * Sur un serveur où le bot est installé → réglages du serveur.
 * Partout ailleurs (MP avec le bot, conversation privée, serveur sans le bot) → réglages perso.
 */
export function resolveScope(interaction: ChatInputCommandInteraction): Scope {
  return interaction.inCachedGuild() ? { kind: "guild", id: interaction.guildId } : { kind: "dm", id: interaction.user.id };
}
