import { aideCommand } from "./aide.js";
import { briefingCommand } from "./briefing.js";
import { configCommand } from "./config.js";
import { indicesCommand } from "./indices.js";
import { mpCommand } from "./mp.js";
import { newsCommand } from "./news.js";
import { pauseCommand, reprendreCommand } from "./pause.js";
import { statutCommand } from "./statut.js";
import type { SlashCommand } from "./types.js";

/** Registre unique des commandes : ajouter une commande = l'ajouter ici. */
export const COMMANDS: readonly SlashCommand[] = [
  mpCommand,
  pauseCommand,
  reprendreCommand,
  indicesCommand,
  configCommand,
  newsCommand,
  briefingCommand,
  statutCommand,
  aideCommand,
];

export const COMMANDS_BY_NAME: ReadonlyMap<string, SlashCommand> = new Map(
  COMMANDS.map((command) => [command.data.name, command]),
);
