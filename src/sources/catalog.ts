import { findInstrument } from "../config/instruments.js";
import type { Env } from "../config/env.js";
import type { AppStateRepository } from "../storage/appStateRepository.js";
import { AlphaVantageSource } from "./alphaVantageSource.js";
import { FinnhubSource } from "./finnhubSource.js";
import { MarketauxSource } from "./marketauxSource.js";
import { MassiveSource } from "./massiveSource.js";
import { RssSource, type RssSourceOptions } from "./rssSource.js";
import type { NewsSource } from "./types.js";

/**
 * Flux RSS par défaut. Vérifier qu'ils répondent depuis ta machine : `npm run sources:check`.
 * Pour en ajouter un : une ligne ici, rien d'autre à toucher.
 */
const STATIC_FEEDS: readonly RssSourceOptions[] = [
  { id: "cnbc-top", name: "CNBC", url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },
  {
    id: "cnbc-market-insider",
    name: "CNBC Market Insider",
    url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20409666",
  },
  { id: "cnbc-investing", name: "CNBC Investing", url: "https://www.cnbc.com/id/15839069/device/rss/rss.html" },
  { id: "marketwatch-top", name: "MarketWatch", url: "https://feeds.marketwatch.com/marketwatch/topstories" },
  { id: "investing-stocks", name: "Investing.com", url: "https://www.investing.com/rss/news_25.rss" },
  { id: "investing-economy", name: "Investing.com", url: "https://www.investing.com/rss/news_14.rss" },
  { id: "seekingalpha-currents", name: "Seeking Alpha", url: "https://seekingalpha.com/market_currents.xml" },
];

type Language = Env["NEWS_LANGUAGE"];

/** Variables utiles au catalogue (les clés absentes désactivent simplement la source). */
export type SourceEnv = Pick<
  Env,
  "NEWS_LANGUAGE" | "MAX_NEWS_AGE_HOURS" | "FINNHUB_API_KEY" | "MASSIVE_API_KEY" | "MARKETAUX_API_KEY" | "ALPHA_VANTAGE_API_KEY"
>;

/** Google News limite les requêtes trop fréquentes : les recherches par instrument tournent toutes les 5 min. */
const GOOGLE_NEWS_INTERVAL_MS = 5 * 60_000;

/** Requêtes Google News "marché général", une par langue. */
const GENERAL_GOOGLE_QUERIES: Readonly<Record<Language, string>> = {
  fr: '("Wall Street" OR "Bourse de Paris" OR "marchés européens") (ouverture OR clôture OR séance OR attendue)',
  en: '("stock futures" OR "Wall Street" OR "stock market today")',
};

export function googleNewsUrl(query: string, language: Language, window = "12h"): string {
  const locale = language === "fr" ? { hl: "fr", gl: "FR", ceid: "FR:fr" } : { hl: "en-US", gl: "US", ceid: "US:en" };
  const params = new URLSearchParams({ q: `when:${window} ${query}`, ...locale });
  return `https://news.google.com/rss/search?${params.toString()}`;
}

/**
 * Fournit la liste des sources à chaque cycle :
 * flux statiques + Finnhub (si clé) + une recherche Google News par instrument prioritaire.
 * Les instances sont mises en cache pour conserver leur état entre les cycles.
 */
export class SourceProvider {
  private readonly staticSources: readonly NewsSource[];
  private readonly instrumentSources = new Map<string, NewsSource>();

  constructor(
    private readonly env: SourceEnv,
    state: AppStateRepository,
    private readonly prioritizedInstrumentIds: () => readonly string[],
  ) {
    const language = env.NEWS_LANGUAGE;
    const lookbackMs = env.MAX_NEWS_AGE_HOURS * 3_600_000;
    this.staticSources = [
      ...STATIC_FEEDS.map((options) => new RssSource(options)),
      new RssSource({
        id: `google-news-markets-${language}`,
        name: "Google News",
        url: googleNewsUrl(GENERAL_GOOGLE_QUERIES[language], language),
        splitPublisherFromTitle: true,
        minIntervalMs: GOOGLE_NEWS_INTERVAL_MS,
      }),
      // API à clé : chacune est optionnelle et cadencée selon son quota gratuit.
      ...(env.FINNHUB_API_KEY ? [new FinnhubSource(env.FINNHUB_API_KEY, state)] : []),
      ...(env.MASSIVE_API_KEY ? [new MassiveSource(env.MASSIVE_API_KEY, lookbackMs)] : []),
      ...(env.MARKETAUX_API_KEY ? [new MarketauxSource(env.MARKETAUX_API_KEY, language, lookbackMs)] : []),
      ...(env.ALPHA_VANTAGE_API_KEY ? [new AlphaVantageSource(env.ALPHA_VANTAGE_API_KEY, lookbackMs)] : []),
    ];
  }

  current(): NewsSource[] {
    return [...this.staticSources, ...this.prioritizedInstrumentIds().flatMap((id) => this.instrumentSource(id))];
  }

  /** Toutes les sources possibles, y compris pour les instruments non prioritaires (script de vérification). */
  all(instrumentIds: readonly string[]): NewsSource[] {
    return [...this.staticSources, ...instrumentIds.flatMap((id) => this.instrumentSource(id))];
  }

  private instrumentSource(instrumentId: string): NewsSource[] {
    const cached = this.instrumentSources.get(instrumentId);
    if (cached) return [cached];

    const instrument = findInstrument(instrumentId);
    if (!instrument) return [];

    const source = new RssSource({
      id: `google-news-${instrument.id.toLowerCase()}`,
      name: "Google News",
      url: googleNewsUrl(instrument.newsQuery, this.env.NEWS_LANGUAGE),
      splitPublisherFromTitle: true,
      minIntervalMs: GOOGLE_NEWS_INTERVAL_MS,
    });
    this.instrumentSources.set(instrumentId, source);
    return [source];
  }
}
