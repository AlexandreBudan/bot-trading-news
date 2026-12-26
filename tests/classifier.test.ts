import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classify, detectBias, resolveBias } from "../src/domain/classifier.js";

describe("classify", () => {
  it("détecte une news pré-ouverture haussière sur Wall Street (FR)", () => {
    const result = classify({ title: "Wall Street attendue en hausse, le Nasdaq porté par la tech" });
    assert.equal(result.isPremarket, true);
    assert.equal(result.bias, "bullish");
    assert.ok(result.instruments.includes("US100"));
    assert.ok(result.instruments.includes("US500"), "Wall Street dans le titre → tous les indices US");
  });

  it("détecte une news pré-ouverture baissière (EN)", () => {
    const result = classify({ title: "Stock futures fall as Treasury yields jump ahead of CPI report" });
    assert.equal(result.isPremarket, true);
    assert.ok(result.instruments.includes("US100"));
    assert.equal(result.isMarketRelated, true);
  });

  it("cible un indice précis sans rattacher les autres", () => {
    const result = classify({ title: "Le CAC 40 recule de 1 % à la mi-séance" });
    assert.deepEqual(result.instruments, ["FRA40"]);
    assert.equal(result.bias, "bearish");
  });

  it("gère les termes avec caractères spéciaux (S&P 500)", () => {
    assert.ok(classify({ title: "S&P 500 hits record high" }).instruments.includes("US500"));
  });

  it("n'utilise pas les mots-clés de marché présents seulement dans le résumé", () => {
    const result = classify({ title: "Apple unveils new iPhone", summary: "Shares were flat on Wall Street." });
    assert.equal(result.instruments.includes("US500"), false);
  });

  it("ne confond pas un mot-clé avec un fragment de mot", () => {
    assert.equal(classify({ title: "Goldman Sachs hires new CFO" }).instruments.includes("GOLD"), false);
    assert.equal(classify({ title: "Download the new app" }).instruments.includes("US30"), false);
  });

  it("marque comme hors marché une news sans rapport", () => {
    const result = classify({ title: "Best hiking trails to visit this fall in Colorado" });
    assert.equal(result.isMarketRelated, false);
    assert.deepEqual(result.instruments, []);
  });
});

describe("detectBias", () => {
  it("privilégie la proposition principale du titre", () => {
    assert.equal(detectBias("Nasdaq futures slide as yields jump"), "bearish");
    assert.equal(detectBias("Stocks rally after inflation falls more than expected"), "bullish");
    assert.equal(detectBias("Le CAC 40 progresse malgré le repli du luxe"), "bullish");
  });
  it("renvoie neutre en cas d'égalité", () => {
    assert.equal(detectBias("Stocks rise and fall in choppy trading"), "neutral");
  });
  it("renvoie neutre sans signal", () => {
    assert.equal(detectBias("Fed minutes due this afternoon"), "neutral");
  });
});

describe("tickers et biais API", () => {
  it("rattache les tickers d'API aux instruments", () => {
    const result = classify({ title: "Chipmakers in focus", tickers: ["qqq", "GLD"] });
    assert.ok(result.instruments.includes("US100"));
    assert.ok(result.instruments.includes("GOLD"));
    assert.equal(result.isMarketRelated, true);
  });

  it("le titre prime sur le sentiment de l'API, qui sert de repli", () => {
    assert.deepEqual(resolveBias("Nasdaq tumbles", "bullish"), { bias: "bearish", biasSource: "title" });
    assert.deepEqual(resolveBias("Fed minutes due", "bullish"), { bias: "bullish", biasSource: "provider" });
    assert.deepEqual(resolveBias("Fed minutes due"), { bias: "neutral", biasSource: "none" });
  });
});
