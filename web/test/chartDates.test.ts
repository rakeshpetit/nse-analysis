import { describe, expect, it } from "vitest";
import { parseChartDates } from "../app/chartDates";

const DAYS = [
  "2019-10-01",
  "2021-11-12",
  "2025-11-11",
  "2025-11-12",
  "2026-02-27",
  "2026-02-28",
  "2026-05-12",
  "2026-08-12",
  "2026-08-31",
  "2026-11-12",
];
const parse = (query: string, days = DAYS) => parseChartDates(new URLSearchParams(query), days);

describe("parseChartDates: range buttons", () => {
  it("shows one year up to the latest Trading Day by default", () => {
    expect(parse("")).toEqual({
      range: "1Y",
      entered: { start: "2025-11-12", end: "2026-11-12" },
      shown: { from: "2025-11-12", to: "2026-11-12" },
      error: undefined,
    });
  });

  it.each([
    ["3M", "2026-08-12"],
    ["6M", "2026-05-12"],
    ["5Y", "2021-11-12"],
    ["All", "2019-10-01"],
  ])("counts %s back from the latest Trading Day, inclusive", (range, from) => {
    expect(parse(`range=${range}`).shown).toEqual({ from, to: "2026-11-12" });
  });

  it("treats an unknown range as the default", () => {
    expect(parse("range=2W").range).toBe("1Y");
  });

  it("clamps a month-end start to the shorter month", () => {
    const days = ["2026-02-27", "2026-02-28", "2026-08-31"];

    expect(parse("range=6M", days).shown).toEqual({ from: "2026-02-28", to: "2026-08-31" });
  });
});

describe("parseChartDates: chosen dates", () => {
  it("charts the Trading Days between them, with no range button in use", () => {
    expect(parse("start=2026-01-01&end=2026-08-20")).toEqual({
      range: undefined,
      entered: { start: "2026-02-27", end: "2026-08-12" },
      shown: { from: "2026-02-27", to: "2026-08-12" },
      error: undefined,
    });
  });

  it("charts the year up to an end given on its own", () => {
    expect(parse("end=2026-08-31").shown).toEqual({ from: "2025-11-11", to: "2026-08-31" });
  });

  it("charts from a start given on its own to the latest Trading Day", () => {
    expect(parse("start=2026-08-12").shown).toEqual({ from: "2026-08-12", to: "2026-11-12" });
  });

  it.each([
    ["start=soon", "The start date isn’t a date."],
    ["end=2026-02-30", "The end date isn’t a date."],
    ["start=2026-08-12&end=2026-05-12", "The end date is before the start date."],
    ["start=2026-09-01&end=2026-09-30", "There is no Trading Day between the start and end dates."],
  ])("explains %s", (query, error) => {
    expect(parse(query)).toMatchObject({ shown: undefined, error });
  });
});
