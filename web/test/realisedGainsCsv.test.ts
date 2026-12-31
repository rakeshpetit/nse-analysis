import { expect, it } from "vitest";
import { realisedGainsCsv } from "../app/realisedGainsCsv";

it("has the note about other shares, a row for each part of a sale, and each year's totals", () => {
  const sale = { securityId: "ID1", symbol: "A,B", soldOn: "2027-02-01" };
  const csv = realisedGainsCsv([
    {
      financialYear: "2026-27",
      gains: [
        { ...sale, quantity: 7, boughtOn: "2026-01-05", receivedPaise: 93_334, costPaise: 70_000, gainPaise: 23_334, term: "long" },
        { ...sale, quantity: 3, boughtOn: "2027-01-04", receivedPaise: 40_001, costPaise: 46_000, gainPaise: -5_999, term: "short" },
      ],
      shortTermPaise: -5_999,
      longTermPaise: 23_334,
    },
  ]);

  const [note, ...rows] = csv.split("\r\n");
  expect(note).toContain("Your demat account also holds shares outside this Portfolio");
  expect(note).toContain("File from the tax statement your broker gives you");
  expect(rows).toEqual([
    "Financial year,Symbol,Security ID,Quantity,Bought on,Sold on,Received,Cost,Short-term gain,Long-term gain",
    '2026-27,"A,B",ID1,7,2026-01-05,2027-02-01,933.34,700.00,,233.34',
    '2026-27,"A,B",ID1,3,2027-01-04,2027-02-01,400.01,460.00,-59.99,',
    "2026-27,Total,,,,,1333.35,1160.00,-59.99,233.34",
    "",
  ]);
});
