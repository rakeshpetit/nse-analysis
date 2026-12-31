import { describe, expect, it } from "vitest";
import { formatPaise, formatPriceTenThousandths, paiseToText, parsePaise, parsePartialPercent, parseTradePrice, parseShareQuantity, percentToText, tradePriceToText, tradeValuePaise } from "../app/money";

describe("parsePaise", () => {
  it.each([
    ["1234.5", 123_450],
    ["0.29", 29],
    ["1,23,456.07", 12_345_607],
    [" 5 ", 500],
  ])("reads %s exactly", (text, paise) => {
    expect(parsePaise(text)).toBe(paise);
  });

  it.each(["", "abc", "-5", "1.234", "1,5", "1e3", "5.", "99999999999999"])("refuses %j", (text) => {
    expect(parsePaise(text)).toBeNull();
  });
});

describe("trade prices", () => {
  it("keep the four decimals an average price can have", () => {
    const price = parseTradePrice("1,234.5678")!;
    expect(tradePriceToText(price)).toBe("1234.5678");
    expect(formatPriceTenThousandths(price)).toBe("₹1,234.5678");
    expect(formatPriceTenThousandths(parseTradePrice("50")!)).toBe("₹50.00");
  });

  it("refuse a fifth decimal", () => {
    expect(parseTradePrice("1.23456")).toBeNull();
  });
});

describe("parseShareQuantity", () => {
  it("reads a whole number of shares", () => {
    expect(parseShareQuantity("1,000")).toBe(1000);
  });

  it.each(["1,5", "1.5", "-1", "", "10000000"])("refuses %j", (text) => {
    expect(parseShareQuantity(text)).toBeNull();
  });
});

describe("tradeValuePaise", () => {
  it("rounds quantity times price to the nearest paisa, half up", () => {
    expect(tradeValuePaise(3, parseTradePrice("33.3333")!)).toBe(10_000); // 99.9999
    expect(tradeValuePaise(1, parseTradePrice("0.0050")!)).toBe(1);
    expect(tradeValuePaise(1, parseTradePrice("0.0049")!)).toBe(0);
  });

  it("is exact where floating point would not be", () => {
    expect(tradeValuePaise(999_999, parseTradePrice("999999.9999")!)).toBe(99_999_899_990_000); // 999998999900.0001
  });
});

describe("showing paise", () => {
  it("groups digits the Indian way and puts the minus before the ₹", () => {
    expect(formatPaise(12_345_607)).toBe("₹1,23,456.07");
    expect(formatPaise(-29)).toBe("-₹0.29");
  });

  it("gives text that reads back as the same amount", () => {
    expect(paiseToText(123_450)).toBe("1234.50");
    expect(parsePaise(paiseToText(7))).toBe(7);
  });

  it("gives a minus for money taken, below a rupee too", () => {
    expect(paiseToText(-5)).toBe("-0.05");
  });
});

describe("part of a cost as a percentage", () => {
  it.each([
    ["4.68", 46_800],
    ["10", 100_000],
    ["0.0001", 1],
    ["99.9999", 999_999],
  ])("reads and writes %s", (text, tenThousandths) => {
    expect(parsePartialPercent(text)).toBe(tenThousandths);
    expect(percentToText(tenThousandths)).toBe(text);
  });

  it.each(["0", "100", "1.23456", "-5", ""])("refuses %o", (text) => {
    expect(parsePartialPercent(text)).toBeNull();
  });
});
