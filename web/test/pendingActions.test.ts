import { describe, expect, it } from "vitest";
import { pendingActions, type CorporateAction } from "../app/pendingActions";
import type { CorporateActionType, EntryContent } from "../app/portfolio";
import { demerger, shareChange, trades } from "./portfolioFixtures";

const EX_DATE = "2026-03-12";
const BOUGHT_BEFORE = trades("2026-03-11", "buy", 100);

function action(type: CorporateActionType, sharesFor: [after: number, before: number] | null, exDate = EX_DATE): CorporateAction {
  return {
    securityId: "id_INFY",
    symbol: "INFY",
    exDate,
    type,
    description: `${type} of ${exDate}`,
    shareRatio: sharesFor && { after: sharesFor[0], before: sharesFor[1] },
  };
}
const dismissal = (actionType: CorporateActionType, date = EX_DATE): EntryContent => ({
  kind: "dismissedAction",
  date,
  security: { securityId: "id_INFY", symbol: "INFY" },
  actionType,
});

describe("pendingActions", () => {
  it.each([
    ["split", [10, 1], 1_000],
    ["bonus", [2, 1], 200],
    ["consolidation", [1, 10], 10],
  ] as const)("suggests what the shares held become in a %s", (type, ratio, quantityAfter) => {
    expect(pendingActions([BOUGHT_BEFORE], [action(type, [...ratio])])).toEqual([
      {
        securityId: "id_INFY",
        symbol: "INFY",
        exDate: EX_DATE,
        type,
        description: `${type} of ${EX_DATE}`,
        held: 100,
        suggestion: { quantityAfter, hasFraction: false },
        waitsFor: null,
      },
    ]);
  });

  it("rounds a fraction of a share down and says there was one", () => {
    expect(pendingActions([trades("2026-03-11", "buy", 5)], [action("bonus", [3, 2])])).toMatchObject([
      { suggestion: { quantityAfter: 7, hasFraction: true } },
    ]);
  });

  it("leaves out shares bought on or after the ex-date", () => {
    const boughtOnIt = trades(EX_DATE, "buy", 30);
    const boughtAfter = trades("2026-03-13", "buy", 7);

    expect(pendingActions([BOUGHT_BEFORE, boughtOnIt, boughtAfter], [action("bonus", [2, 1])])).toMatchObject([
      { held: 100, suggestion: { quantityAfter: 200 } },
    ]);
    expect(pendingActions([boughtOnIt, boughtAfter], [action("bonus", [2, 1])])).toEqual([]);
  });

  it("still suggests one whose shares were sold after it, but not before it", () => {
    expect(pendingActions([BOUGHT_BEFORE, trades("2026-04-01", "sell", 100)], [action("bonus", [2, 1])])).toMatchObject([
      { held: 100 },
    ]);
    expect(pendingActions([BOUGHT_BEFORE, trades("2026-03-11", "sell", 100)], [action("bonus", [2, 1])])).toEqual([]);
  });

  it("asks for the earlier of two actions first, and counts it in the next once recorded", () => {
    const actions = [action("bonus", [2, 1], "2026-06-01"), action("split", [5, 1])];

    expect(pendingActions([BOUGHT_BEFORE], actions)).toMatchObject([
      { type: "split", waitsFor: null, suggestion: { quantityAfter: 500 } },
      { type: "bonus", waitsFor: { type: "split", exDate: EX_DATE } },
    ]);
    // The owner corrected 500 to 480.
    expect(pendingActions([BOUGHT_BEFORE, shareChange(EX_DATE, "split", 100, 480)], actions)).toMatchObject([
      { type: "bonus", held: 480, waitsFor: null, suggestion: { quantityAfter: 960 } },
    ]);
  });

  it("asks for the split before the bonus when both have one ex-date", () => {
    const actions = [action("bonus", [2, 1]), action("split", [5, 1])];

    expect(pendingActions([BOUGHT_BEFORE], actions).map((a) => a.type)).toEqual(["split", "bonus"]);
    expect(pendingActions([BOUGHT_BEFORE, shareChange(EX_DATE, "split", 100, 500)], actions)).toMatchObject([
      { type: "bonus", held: 500, suggestion: { quantityAfter: 1_000 } },
    ]);
  });

  it("points out a rights issue and a demerger without a quantity, beside a bonus too", () => {
    expect(pendingActions([BOUGHT_BEFORE], [action("rights", null), action("demerger", null), action("bonus", [2, 1])])).toMatchObject([
      { type: "bonus", suggestion: { quantityAfter: 200 } },
      { type: "demerger", suggestion: null, waitsFor: null },
      { type: "rights", suggestion: null, waitsFor: null },
    ]);
  });

  it("treats two of one type on one ex-date as one", () => {
    expect(pendingActions([BOUGHT_BEFORE], [action("bonus", [2, 1]), action("bonus", [3, 1])])).toMatchObject([
      { suggestion: { quantityAfter: 600 }, description: `bonus of ${EX_DATE}, bonus of ${EX_DATE}` },
    ]);
  });

  it("no longer has one that was recorded or dismissed, and keeps the others of its ex-date", () => {
    const actions = [action("bonus", [2, 1]), action("rights", null), action("demerger", null)];
    const typesLeft = (entry: EntryContent) => pendingActions([BOUGHT_BEFORE, entry], actions).map((a) => a.type);

    expect(typesLeft(shareChange(EX_DATE, "bonus", 100, 200))).toEqual(["demerger", "rights"]);
    expect(typesLeft(dismissal("bonus"))).toEqual(["demerger", "rights"]);
    expect(typesLeft(dismissal("rights"))).toEqual(["bonus", "demerger"]);
    expect(typesLeft(demerger(EX_DATE, "INFY", { symbol: "NEWCO", quantity: 10, costMovedPct: 20 }))).toEqual(["bonus", "rights"]);
    expect(typesLeft(dismissal("bonus", "2026-03-13"))).toEqual(["bonus", "demerger", "rights"]);
  });
});
