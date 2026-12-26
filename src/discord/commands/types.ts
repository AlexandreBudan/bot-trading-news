import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { Env } from "../../config/env.js";
import type { NewsRepository } from "../../storage/newsRepository.js";
import type { SourceStatus } from "../../services/sourceScheduler.js";
import type { Scope, SubscriptionRepository } from "../../storage/subscriptionRepository.js";

/** Dépendances injectées dans chaque commande (pas d'import de singletons). */
export interface CommandContext {
  readonly subscriptions: SubscriptionRepository;
  readonly newsRepo: NewsRepository;
  readonly env: Pick<Env, "TIMEZONE">;
  /** État de santé des sources (lu par /statut). */
  readonly sourceStatus: () => readonly SourceStatus[];
}

export interface SlashCommand {
  readonly data: { readonly name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  /**
   * @param scope serveur si la commande est lancée sur un serveur où le bot est installé,
   *              sinon l'utilisateur lui-même (MP, appli installée sur son compte).
   */
  execute(interaction: ChatInputCommandInteraction, context: CommandContext, scope: Scope): Promise<void>;
}
