export type Bias = "bullish" | "bearish" | "neutral";

/** Origine du biais affiché : heuristique sur le titre, sentiment fourni par l'API, ou aucun signal. */
export type BiasSource = "title" | "provider" | "none";

/** Article tel que renvoyé par une source, avant toute analyse. */
export interface RawNewsItem {
  readonly sourceId: string;
  /** Média d'origine (CNBC, Zonebourse…), pas forcément la source technique (Google News, Marketaux…). */
  readonly sourceName: string;
  readonly title: string;
  readonly url: string;
  readonly summary?: string;
  readonly publishedAt: Date;
  /** Tickers cités, quand l'API les fournit (QQQ, SPY, CRYPTO:BTC…). */
  readonly tickers?: readonly string[];
  /** Sentiment calculé par l'API, quand elle en fournit un. */
  readonly sentiment?: Bias;
}

/** Résultat de l'analyse d'un article. */
export interface Classification {
  /** Identifiants d'instruments concernés (cf. config/instruments.ts). */
  readonly instruments: readonly string[];
  readonly isPremarket: boolean;
  readonly bias: Bias;
  readonly biasSource: BiasSource;
  /** Vrai si l'article parle de marchés/macro (filtre du mode général "marche"). */
  readonly isMarketRelated: boolean;
}

export interface NewsItem extends RawNewsItem, Classification {
  /** Hash de l'URL normalisée. */
  readonly id: string;
  /** Hash du titre normalisé, pour repérer la même info publiée par plusieurs sources. */
  readonly titleHash: string;
}
