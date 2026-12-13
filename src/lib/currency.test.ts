import { describe, expect, it } from "vitest";
import {
  convertCurrency,
  formatMultiCurrencyTotals,
  parseFxRates,
} from "./currency";

describe("currency utilities", () => {
  it("converts EUR to USD using FX map", () => {
    const rates = parseFxRates(JSON.stringify({ USD: 1, EUR: 1.1 }));
    const usd = convertCurrency(10, "EUR", "USD", rates);
    expect(usd).toBeCloseTo(11, 5);
  });

  it("formats native totals without conversion when disabled", () => {
    const rates = parseFxRates();
    const out = formatMultiCurrencyTotals(
      { EUR: 0.04, USD: 0.08 },
      {
        preferredCurrency: "USD",
        showConvertedTotals: false,
        fxRates: rates,
        suffix: "/hr",
      },
    );
    expect(out.native).toContain("/hr");
    expect(out.native).toContain(" + ");
    expect(out.converted).toBeNull();
  });

  it("includes approximate converted total when enabled", () => {
    const rates = parseFxRates(JSON.stringify({ USD: 1, EUR: 1.1 }));
    const out = formatMultiCurrencyTotals(
      { EUR: 10, USD: 5 },
      {
        preferredCurrency: "USD",
        showConvertedTotals: true,
        fxRates: rates,
        decimals: 2,
      },
    );
    expect(out.converted).toContain("≈");
    expect(out.converted).toContain("16.00");
  });
});
