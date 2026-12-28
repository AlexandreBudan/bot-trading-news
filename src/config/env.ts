import { existsSync } from "node:fs";
import { z } from "zod";
import { parseQuietHours } from "../services/notificationPolicy.js";
import { findInstrument, INSTRUMENTS } from "./instruments.js";

/** Chaîne optionnelle : une valeur vide dans le .env est traitée comme absente. */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

/** Une ligne laissée vide dans le .env (`X=`) prend la valeur par défaut, au lieu de devenir 0. */
const blankAsUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const integer = (defaultValue: number, min: number, max: number) =>
  z.preprocess(blankAsUndefined, z.coerce.number().int().min(min).max(max).default(defaultValue));

/** Bruit constaté dans les flux : fiches de cotation, démarchage d'avocats, cours de l'or vietnamien. */
const DEFAULT_EXCLUDED_KEYWORDS =
  "cotation bourse,class action,suffered losses,shareholder alert,investor alert,sjc,vnd";

const ONE_DAY_MINUTES = 1440;

const EnvSchema = z.object({
  DISCORD_TOKEN: z.string({ error: "DISCORD_TOKEN est obligatoire (voir .env.example)" }).trim().min(1, "DISCORD_TOKEN est obligatoire (voir .env.example)"),
  FINNHUB_API_KEY: optionalString,
  MASSIVE_API_KEY: optionalString,
  MARKETAUX_API_KEY: optionalString,
  ALPHA_VANTAGE_API_KEY: optionalString,
  /** Instruments prioritaires activés pour le propriétaire de l'appli au premier démarrage ("US100,FRA40"). */
  OWNER_INSTRUMENTS: z
    .string()
    .default("")
    .transform((value) => value.split(",").map((id) => id.trim().toUpperCase()).filter(Boolean))
    .refine((ids) => ids.every((id) => findInstrument(id)), {
      error: `OWNER_INSTRUMENTS : instrument inconnu (disponibles : ${INSTRUMENTS.map((i) => i.id).join(", ")})`,
    }),
  NEWS_LANGUAGE: z.enum(["fr", "en"]).default("fr"),
  POLL_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(120),
  MAX_NEWS_AGE_HOURS: z.coerce.number().positive().default(6),
  DATABASE_PATH: z.string().trim().min(1).default("data/bot.sqlite"),
  TIMEZONE: z.string().trim().min(1).default("Europe/Paris").refine(isTimeZone, { error: "TIMEZONE : fuseau inconnu (ex. Europe/Paris)" }),
  NOTIFY_PRIORITY_INTERVAL_MINUTES: integer(30, 0, ONE_DAY_MINUTES),
  NOTIFY_GENERAL_INTERVAL_MINUTES: integer(120, 0, ONE_DAY_MINUTES),
  NOTIFY_MAX_PER_SEND: integer(5, 1, 10),
  NOTIFY_GENERAL_SILENT: z.preprocess(blankAsUndefined, z.stringbool().default(true)),
  NOTIFY_QUIET_HOURS: optionalString.transform((value, ctx) => {
    if (!value) return undefined;
    const range = parseQuietHours(value);
    if (!range) ctx.addIssue({ code: "custom", message: "NOTIFY_QUIET_HOURS : format attendu HH:MM-HH:MM (ex. 22:00-07:00)" });
    return range;
  }),
  /** Une valeur vide désactive le filtre ; une variable absente garde la liste par défaut. */
  EXCLUDED_TITLE_KEYWORDS: z
    .string()
    .default(DEFAULT_EXCLUDED_KEYWORDS)
    .transform((value) => value.split(",").map((term) => term.trim()).filter(Boolean)),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof EnvSchema>;

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("fr-FR", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Charge `.env` s'il existe (dev local), puis valide les variables.
 * En Docker, les variables arrivent par `env_file` : le fichier est alors absent, ce qui est normal.
 * @throws Error lisible listant toutes les variables invalides.
 */
export function loadEnv(envFile = ".env"): Env {
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
