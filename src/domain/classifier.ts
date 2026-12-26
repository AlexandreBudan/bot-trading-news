import { INSTRUMENTS, MARKET_KEYWORDS, type Instrument, type MarketId } from "../config/instruments.js";
import { buildTermsRegExp } from "./text.js";
import type { Bias, BiasSource, Classification } from "./types.js";

/**
 * Classifieur heuristique (mots-clés FR/EN).
 * Volontairement simple et déterministe : il sert à router et à étiqueter les news,
 * pas à prendre une décision de trading. Les regex sont compilées une seule fois.
 */

// 1. Vocabulaire
const PREMARKET_TERMS = [
  "futures", "stock futures", "premarket", "pre-market", "pre market", "before the bell", "ahead of the open",
  "ahead of the bell", "opening bell", "set to open", "poised to open", "expected to open", "pre-open",
  "avant-bourse", "pré-ouverture", "préouverture", "pré-marché", "à l'ouverture", "attendue en hausse",
  "attendue en baisse", "attendu en hausse", "attendu en baisse", "attendues en hausse", "attendues en baisse",
  "ouverture en hausse", "ouverture en baisse", "contrats à terme",
];

const BULLISH_TERMS = [
  "rise", "rises", "rising", "rose", "higher", "gain", "gains", "gained", "climb", "climbs", "climbed",
  "rally", "rallies", "rallied", "jump", "jumps", "jumped", "surge", "surges", "surged", "soar", "soars",
  "soared", "rebound", "rebounds", "rebounded", "advance", "advances", "record high", "all-time high",
  "hausse", "en hausse", "progresse", "progression", "grimpe", "rebondit", "rebond", "bondit", "s'envole",
  "gagne", "avance", "sommet historique", "plus haut historique", "optimisme",
];

const BEARISH_TERMS = [
  "fall", "falls", "falling", "fell", "lower", "drop", "drops", "dropped", "slide", "slides", "slid",
  "slip", "slips", "slipped", "slump", "slumps", "slumped", "tumble", "tumbles", "tumbled", "sink", "sinks",
  "sank", "decline", "declines", "declined", "plunge", "plunges", "plunged", "sell-off", "selloff", "losses",
  "retreat", "retreats", "baisse", "en baisse", "recule", "repli", "se replie", "chute", "plonge", "lâche",
  "perd", "dévisse", "cède", "pessimisme", "décroche",
];

const MACRO_TERMS = [
  "fed", "fomc", "powell", "federal reserve", "inflation", "cpi", "pce", "jobs report", "payrolls", "nonfarm",
  "unemployment", "treasury yields", "bond yields", "yields", "rate cut", "rate cuts", "rate hike", "interest rates",
  "ecb", "bce", "lagarde", "earnings", "gdp", "recession", "tariff", "tariffs", "stocks", "stock market", "markets",
  "investors", "traders", "bourse", "bourses", "marchés", "actions", "indices", "taux", "banque centrale",
  "résultats", "pib", "récession", "droits de douane", "emploi", "chômage", "obligataire",
];

// 2. Regex compilées
interface CompiledInstrument {
  readonly instrument: Instrument;
  readonly regex: RegExp | null;
  readonly tickers: ReadonlySet<string>;
}

const COMPILED_INSTRUMENTS: readonly CompiledInstrument[] = INSTRUMENTS.map((instrument) => ({
  instrument,
  regex: buildTermsRegExp(instrument.keywords),
  tickers: new Set(instrument.tickers.map((ticker) => ticker.toUpperCase())),
}));

const MARKET_REGEX = new Map<MarketId, RegExp | null>(
  (Object.keys(MARKET_KEYWORDS) as MarketId[]).map((market) => [market, buildTermsRegExp(MARKET_KEYWORDS[market])]),
);

const PREMARKET_REGEX = buildTermsRegExp(PREMARKET_TERMS);
const MACRO_REGEX = buildTermsRegExp(MACRO_TERMS);
const BULLISH_REGEX = new RegExp(buildTermsRegExp(BULLISH_TERMS)?.source ?? "(?!)", "giu");
const BEARISH_REGEX = new RegExp(buildTermsRegExp(BEARISH_TERMS)?.source ?? "(?!)", "giu");

// 3. API
export interface ClassifiableText {
  readonly title: string;
  readonly summary?: string | undefined;
  readonly tickers?: readonly string[] | undefined;
  readonly sentiment?: Bias | undefined;
}

export function classify({ title, summary = "", tickers = [], sentiment }: ClassifiableText): Classification {
  const fullText = `${title} ${summary}`;
  const instruments = detectInstruments(title, fullText, tickers);
  const isPremarket = PREMARKET_REGEX?.test(fullText) ?? false;
  const isMarketRelated =
    instruments.length > 0 || isPremarket || tickers.length > 0 || (MACRO_REGEX?.test(fullText) ?? false);

  return { instruments, isPremarket, ...resolveBias(title, sentiment), isMarketRelated };
}

/**
 * Le titre décrit le mouvement du marché ("Nasdaq futures slide") : il prime.
 * Le sentiment des API porte sur les sociétés citées : il ne sert qu'en repli, quand le titre ne tranche pas.
 */
export function resolveBias(title: string, providerSentiment?: Bias): { bias: Bias; biasSource: BiasSource } {
  const fromTitle = detectBias(title);
  if (fromTitle !== "neutral") return { bias: fromTitle, biasSource: "title" };
  if (providerSentiment) return { bias: providerSentiment, biasSource: "provider" };
  return { bias: "neutral", biasSource: "none" };
}

/** Instruments cités explicitement (titre + résumé), via leur marché (titre seulement) ou via les tickers de l'API. */
export function detectInstruments(title: string, fullText: string, tickers: readonly string[] = []): string[] {
  const matchedMarkets = new Set<MarketId>();
  for (const [market, regex] of MARKET_REGEX) {
    if (regex?.test(title)) matchedMarkets.add(market);
  }
  const upperTickers = tickers.map((ticker) => ticker.toUpperCase());

  return COMPILED_INSTRUMENTS.filter(
    ({ instrument, regex, tickers: known }) =>
      matchedMarkets.has(instrument.market) ||
      upperTickers.some((ticker) => known.has(ticker)) ||
      (regex?.test(fullText) ?? false),
  ).map(({ instrument }) => instrument.id);
}

/**
 * Les titres financiers annoncent le mouvement principal d'abord, puis la cause :
 * "Nasdaq futures slide as yields jump". On isole donc la proposition principale.
 */
const CLAUSE_SEPARATOR = /\s+(?:as|after|amid|while|despite|on|ahead of|alors que|après|malgré|sur fond de|avant)\s+|[,;:–—]\s*/iu;

/**
 * Biais calculé sur le titre uniquement (le résumé mélange souvent hausses et baisses) :
 * d'abord sur la proposition principale, puis sur le titre entier si elle ne tranche pas.
 * Égalité ou absence de signal → neutre.
 */
export function detectBias(title: string): Bias {
  const mainClause = title.split(CLAUSE_SEPARATOR)[0] ?? title;
  const mainBias = countBias(mainClause);
  return mainBias !== "neutral" ? mainBias : countBias(title);
}

function countBias(text: string): Bias {
  const bullish = text.match(BULLISH_REGEX)?.length ?? 0;
  const bearish = text.match(BEARISH_REGEX)?.length ?? 0;
  if (bullish > bearish) return "bullish";
  if (bearish > bullish) return "bearish";
  return "neutral";
}
