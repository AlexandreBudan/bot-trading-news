import type { RawNewsItem } from "../domain/types.js";

/** Contrat commun à toutes les sources : une source sait seulement récupérer ses derniers articles. */
export interface NewsSource {
  readonly id: string;
  readonly name: string;
  /**
   * Intervalle minimal entre deux appels, pour tenir les quotas des offres gratuites
   * (ex. Alpha Vantage : 25 requêtes/jour → 1 appel/heure). Absent = à chaque cycle.
   */
  readonly minIntervalMs?: number;
  fetchLatest(): Promise<RawNewsItem[]>;
}
