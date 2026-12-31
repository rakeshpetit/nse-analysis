import { describe, expect, it } from "vitest";
import { parseBacktestSettings } from "../app/backtestSettings";

/** 2026-03-07 and 08 are a weekend. */
const FACTOR_DAYS = ["2026-03-04", "2026-03-05", "2026-03-06", "2026-03-09", "2026-03-10"];
const parse = (query = "") => parseBacktestSettings(new URLSearchParams(query), FACTOR_DAYS)!;

describe("parseBacktestSettings", () => {
  it("defaults to every day that can be traded on", () => {
    expect(parse()).toMatchObject({
      settings: { startDay: "2026-03-05", endDay: "2026-03-10", stockCount: 20, exitRank: 50, trimLimit: null, seed: 2_000_000 },
      errors: [],
      redundantParams: [],
    });
  });

  it("starts a Screen with a Market Cap limit when Market Caps do, and says so", () => {
    const from = (query: string) => parseBacktestSettings(new URLSearchParams(query), FACTOR_DAYS, "2026-03-06")!;
    expect(from("").settings).toMatchObject({ startDay: "2026-03-09" });
    expect(from("start=2026-03-05").errors).toEqual([
      "The earliest start date is 9 Mar 2026, as this Screen has a Market Cap limit and there are no Market Caps before it.",
    ]);
  });

  it("gives nothing when fewer than two days can be ranked", () => {
    expect(parseBacktestSettings(new URLSearchParams(), FACTOR_DAYS.slice(0, 1))).toBeNull();
    expect(parseBacktestSettings(new URLSearchParams(), FACTOR_DAYS, "2026-03-10")).toBeNull();
  });

  it("moves a start off a holiday forward, and an end back", () => {
    expect(parse("start=2026-03-07&end=2030-01-01").settings).toMatchObject({ startDay: "2026-03-09", endDay: "2026-03-10" });
    expect(parse("end=2026-03-08").settings).toMatchObject({ endDay: "2026-03-06" });
  });

  it("names the parameters that repeat a default", () => {
    expect(parse("start=2026-03-05&stocks=20&exitRank=50&seed=100").redundantParams).toEqual(["start", "stocks", "exitRank"]);
  });

  it("takes an empty Exit Rank as none", () => {
    expect(parse("exitRank=")).toMatchObject({ settings: { exitRank: null }, redundantParams: [] });
  });

  it("takes a Trim Limit above an equal share, and an empty one as none", () => {
    expect(parse("trimLimit=5.1")).toMatchObject({ settings: { trimLimit: 5.1 }, redundantParams: [] });
    expect(parse("trimLimit=")).toMatchObject({ settings: { trimLimit: null }, redundantParams: ["trimLimit"] });
  });

  it.each([
    ["start=2026-03-04", "earliest start date is 5 Mar 2026"],
    ["start=2026-03-11", "after the latest Trading Day"],
    ["start=2026-02-30", "start date isn’t a date"],
    ["end=soon", "end date isn’t a date"],
    ["start=2026-03-09&end=2026-03-06", "before the start date"],
    ["start=2026-03-07&end=2026-03-08", "no Trading Day between"],
    ["stocks=0", "whole number from 1 to 50"],
    ["stocks=51&exitRank=60", "whole number from 1 to 50"],
    ["stocks=2.5", "whole number from 1 to 50"],
    ["exitRank=x", "Exit Rank must be a whole number"],
    ["exitRank=20", "higher than the number of stocks (20)"],
    ["stocks=50", "higher than the number of stocks (50)"],
    ["trimLimit=5", "above an equal share of the 20 stocks (5.00%) and below 100%"],
    ["stocks=10&trimLimit=10", "above an equal share of the 10 stocks (10.00%)"],
    ["trimLimit=100", "below 100%"],
    ["trimLimit=-10", "below 100%"],
    ["trimLimit=ten", "below 100%"],
    ["stocks=1&trimLimit=50", "needs at least 2 stocks"],
    ["seed=0", "above zero"],
    ["seed=-5", "above zero"],
  ])("explains what is wrong with %s", (query, message) => {
    const { settings, errors } = parse(query);
    expect(settings).toBeUndefined();
    expect(errors).toEqual([expect.stringContaining(message)]);
  });
});
