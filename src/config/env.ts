import { existsSync } from "node:fs";
import { z } from "zod";
import { findInstrument, INSTRUMENTS } from "./instruments.js";

/** Chaîne optionnelle : une valeur vide dans le .env est traitée comme absente. */
const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined));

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
  TIMEZONE: z.string().trim().min(1).default("Europe/Paris"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof EnvSchema>;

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
