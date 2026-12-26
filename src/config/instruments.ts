/**
 * Catalogue des instruments suivis.
 * Les identifiants reprennent les noms XTB (US100, FRA40…) pour coller à ce que tu trades.
 *
 * - `keywords` : termes propres à l'instrument, cherchés dans le titre ET le résumé.
 * - `market`   : rattachement à un marché ; les mots-clés de marché (ex. "Wall Street")
 *                ne sont cherchés que dans le TITRE, pour éviter qu'un article qui cite
 *                Wall Street en passant ne déclenche une alerte prioritaire.
 * - `newsQuery`: requête Google News ajoutée automatiquement quand l'instrument est prioritaire.
 */
export type MarketId = "US" | "EU" | "FR" | "DE" | "UK" | "JP" | "HK" | "COMMODITIES" | "FX" | "CRYPTO";

export interface Instrument {
  readonly id: string;
  readonly label: string;
  readonly market: MarketId;
  readonly keywords: readonly string[];
  /** Tickers renvoyés par les API (ETF répliquants, futures, symboles Alpha Vantage…). Comparaison insensible à la casse. */
  readonly tickers: readonly string[];
  readonly newsQuery: string;
}

export const MARKET_KEYWORDS: Readonly<Record<MarketId, readonly string[]>> = {
  US: [
    "wall street", "us stocks", "u.s. stocks", "stock futures", "us futures", "u.s. futures",
    "american stocks", "bourse de new york", "marchés américains", "actions américaines", "bourses américaines",
  ],
  EU: ["european stocks", "european markets", "europe stocks", "bourses européennes", "marchés européens"],
  FR: ["bourse de paris", "paris bourse", "french stocks", "place parisienne"],
  DE: ["frankfurt stocks", "german stocks", "bourse de francfort"],
  UK: ["london stocks", "uk stocks", "british stocks", "bourse de londres"],
  JP: ["japanese stocks", "tokyo stocks", "bourse de tokyo"],
  HK: ["hong kong stocks", "bourse de hong kong"],
  COMMODITIES: [],
  FX: [],
  CRYPTO: [],
};

export const INSTRUMENTS: readonly Instrument[] = [
  {
    id: "US100", label: "Nasdaq 100", market: "US",
    keywords: ["nasdaq", "nasdaq 100", "nasdaq-100", "us100", "us tech 100", "ndx", "qqq", "tech stocks", "valeurs technologiques"],
    tickers: ["QQQ", "NDX", "^NDX", "NQ=F", "QQQM", "TQQQ", "I:NDX"],
    newsQuery: '"Nasdaq" OR "US100" OR "Wall Street"',
  },
  {
    id: "US500", label: "S&P 500", market: "US",
    keywords: ["s&p 500", "s&p500", "s&p", "sp500", "spx", "us500"],
    tickers: ["SPY", "SPX", "^GSPC", "^SPX", "ES=F", "VOO", "IVV", "I:SPX"],
    newsQuery: '"S&P 500" OR "Wall Street"',
  },
  {
    id: "US30", label: "Dow Jones", market: "US",
    keywords: ["dow jones", "dow", "djia", "us30", "blue chips"],
    tickers: ["DIA", "DJI", "^DJI", "YM=F", "I:DJI"],
    newsQuery: '"Dow Jones" OR "Wall Street"',
  },
  {
    id: "US2000", label: "Russell 2000", market: "US",
    keywords: ["russell 2000", "small caps", "small-caps", "small-cap", "us2000"],
    tickers: ["IWM", "RUT", "^RUT", "RTY=F", "I:RUT"],
    newsQuery: '"Russell 2000"',
  },
  {
    id: "VIX", label: "VIX (volatilité)", market: "US",
    keywords: ["vix", "volatility index", "indice de la peur", "fear gauge"],
    tickers: ["VIX", "^VIX", "VXX", "UVXY", "I:VIX"],
    newsQuery: '"VIX" volatilité',
  },
  {
    id: "FRA40", label: "CAC 40", market: "FR",
    keywords: ["cac 40", "cac40", "cac", "fra40", "sbf 120"],
    tickers: ["^FCHI", "PX1", "FCHI", "CAC"],
    newsQuery: '"CAC 40" OR "Bourse de Paris"',
  },
  {
    id: "DE40", label: "DAX", market: "DE",
    keywords: ["dax", "dax 40", "de40", "ger40"],
    tickers: ["^GDAXI", "DAX", "GDAXI", "EWG"],
    newsQuery: '"DAX" Francfort',
  },
  {
    id: "UK100", label: "FTSE 100", market: "UK",
    keywords: ["ftse", "ftse 100", "uk100", "footsie"],
    tickers: ["^FTSE", "UKX", "FTSE", "EWU"],
    newsQuery: '"FTSE 100"',
  },
  {
    id: "EU50", label: "Euro Stoxx 50", market: "EU",
    keywords: ["euro stoxx", "euro stoxx 50", "eurostoxx", "stoxx 600", "stoxx 50", "eu50"],
    tickers: ["^STOXX50E", "SX5E", "FEZ", "^STOXX"],
    newsQuery: '"Euro Stoxx 50" OR "Stoxx 600"',
  },
  {
    id: "JP225", label: "Nikkei 225", market: "JP",
    keywords: ["nikkei", "nikkei 225", "jp225", "topix"],
    tickers: ["^N225", "N225", "NKY", "EWJ"],
    newsQuery: '"Nikkei"',
  },
  {
    id: "HK50", label: "Hang Seng", market: "HK",
    keywords: ["hang seng", "hk50", "hsi"],
    tickers: ["^HSI", "HSI", "EWH"],
    newsQuery: '"Hang Seng"',
  },
  {
    id: "GOLD", label: "Or", market: "COMMODITIES",
    keywords: ["gold", "gold prices", "xau", "xauusd", "cours de l'or", "prix de l'or", "métal jaune", "l'once d'or"],
    tickers: ["GLD", "IAU", "GC=F", "XAUUSD", "XAU", "C:XAUUSD"],
    newsQuery: '"prix de l\'or" OR "cours de l\'or" OR "gold price"',
  },
  {
    id: "OIL", label: "Pétrole (WTI / Brent)", market: "COMMODITIES",
    keywords: ["oil", "crude", "brent", "wti", "opec", "opep", "pétrole", "or noir"],
    tickers: ["USO", "CL=F", "BZ=F", "BNO", "XLE"],
    newsQuery: 'pétrole (Brent OR WTI)',
  },
  {
    id: "EURUSD", label: "EUR/USD", market: "FX",
    keywords: ["eur/usd", "eurusd", "euro-dollar", "euro dollar", "parité euro"],
    tickers: ["FOREX:EUR", "EURUSD", "EUR/USD", "C:EURUSD", "FXE"],
    newsQuery: '"euro dollar" OR "EUR/USD"',
  },
  {
    id: "BTC", label: "Bitcoin", market: "CRYPTO",
    keywords: ["bitcoin", "btc", "btcusd"],
    tickers: ["CRYPTO:BTC", "BTC", "BTCUSD", "BTC-USD", "X:BTCUSD", "IBIT", "GBTC"],
    newsQuery: '"bitcoin"',
  },
];

const INSTRUMENT_BY_ID = new Map(INSTRUMENTS.map((instrument) => [instrument.id, instrument]));

export function findInstrument(id: string): Instrument | undefined {
  return INSTRUMENT_BY_ID.get(id);
}

/** Libellé court pour l'affichage : "US100 (Nasdaq 100)". */
export function instrumentLabel(id: string): string {
  const instrument = findInstrument(id);
  return instrument ? `${instrument.id} (${instrument.label})` : id;
}
