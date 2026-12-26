/**
 * Vérifie que chaque source répond depuis la machine courante.
 * Usage : npm run sources:check   (ne nécessite pas de token Discord)
 */
import { existsSync } from "node:fs";
import { INSTRUMENTS } from "../src/config/instruments.js";
import { toNewsItem } from "../src/domain/newsFactory.js";
import { SourceProvider } from "../src/sources/catalog.js";
import { AppStateRepository } from "../src/storage/appStateRepository.js";
import { openDatabase } from "../src/storage/db.js";

if (existsSync(".env")) process.loadEnvFile(".env");

const key = (name: string) => process.env[name]?.trim() || undefined;
const state = new AppStateRepository(openDatabase(":memory:"));
const provider = new SourceProvider(
  {
    NEWS_LANGUAGE: process.env.NEWS_LANGUAGE === "en" ? "en" : "fr",
    MAX_NEWS_AGE_HOURS: Number(process.env.MAX_NEWS_AGE_HOURS) || 6,
    FINNHUB_API_KEY: key("FINNHUB_API_KEY"),
    MASSIVE_API_KEY: key("MASSIVE_API_KEY"),
    MARKETAUX_API_KEY: key("MARKETAUX_API_KEY"),
    ALPHA_VANTAGE_API_KEY: key("ALPHA_VANTAGE_API_KEY"),
  },
  state,
  () => [],
);

const sources = provider.all(INSTRUMENTS.map((instrument) => instrument.id));
let failures = 0;

for (const source of sources) {
  const started = Date.now();
  try {
    const items = await source.fetchLatest();
    const first = items[0] ? toNewsItem(items[0]) : undefined;
    const sample = first
      ? ` — « ${first.title.slice(0, 70)} » [${first.instruments.join(",") || "général"} · ${first.bias}${first.biasSource === "provider" ? " (API)" : ""}]`
      : "";
    console.log(`✅ ${source.id.padEnd(28)} ${String(items.length).padStart(3)} items ${Date.now() - started}ms${sample}`);
  } catch (error) {
    failures++;
    console.log(`❌ ${source.id.padEnd(28)} ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log(`\n${sources.length - failures}/${sources.length} sources OK`);
const missing = ["FINNHUB_API_KEY", "MASSIVE_API_KEY", "MARKETAUX_API_KEY", "ALPHA_VANTAGE_API_KEY"].filter((name) => !key(name));
if (missing.length > 0) console.log(`Sources API désactivées (clé absente) : ${missing.join(", ")}`);
process.exit(failures === sources.length ? 1 : 0);
