import type { Bias } from "../domain/types.js";

/** Score continu (-1 → 1) vers biais ; la zone morte évite de qualifier un score quasi nul. */
export function biasFromScore(score: number, threshold = 0.15): Bias {
  if (score >= threshold) return "bullish";
  if (score <= -threshold) return "bearish";
  return "neutral";
}

/** Biais majoritaire d'une liste (égalité → neutre). `undefined` si la liste est vide. */
export function majorityBias(biases: readonly Bias[]): Bias | undefined {
  if (biases.length === 0) return undefined;
  const bullish = biases.filter((bias) => bias === "bullish").length;
  const bearish = biases.filter((bias) => bias === "bearish").length;
  if (bullish > bearish) return "bullish";
  if (bearish > bullish) return "bearish";
  return "neutral";
}

/** Moyenne simple, `undefined` si aucune valeur exploitable. */
export function average(values: readonly number[]): number | undefined {
  const finite = values.filter(Number.isFinite);
  return finite.length > 0 ? finite.reduce((sum, value) => sum + value, 0) / finite.length : undefined;
}
