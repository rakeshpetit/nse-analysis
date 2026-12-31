import { describe, expect, it } from "vitest";
import { parseTradePrice } from "../app/money";
import type { EntryContent } from "../app/portfolio";
import { portfolioCsv } from "../app/portfolioCsv";

const HEADER =
  "Entry,Date,What,Symbol,Security ID,Quantity,Price,Value,Brokerage,Exchange transaction charges,Clearing charges," +
  "CGST,SGST,IGST,Securities transaction tax,SEBI turnover fees,Stamp duty,Other,Paid to your bank,Cash in or out";

const csvOf = (...contents: EntryContent[]) => portfolioCsv(contents.map((content, i) => ({ id: i + 1, content })));

describe("the CSV of a Portfolio", () => {
  it("has a row for each trade, with its share of the day's charges", () => {
    const day: EntryContent = {
      kind: "trades",
      date: "2026-12-01",
      trades: [
        { side: "buy", securityId: "ID1", symbol: "INFY", quantity: 10, priceTenThousandths: parseTradePrice("100.1234")! },
        { side: "sell", securityId: "ID2", symbol: "M&M", quantity: 5, priceTenThousandths: parseTradePrice("200")! },
      ],
      charges: { brokerage: 4000, stt: 3 },
    };

    expect(csvOf(day)).toBe(
      [
        HEADER,
        "1,2026-12-01,Bought,INFY,ID1,10,100.1234,1001.23,20.01,,,,,,0.02,,,,,-1021.26",
        "1,2026-12-01,Sold,M&M,ID2,5,200.00,1000.00,19.99,,,,,,0.01,,,,,980.00",
        "",
      ].join("\r\n"),
    );
  });

  it("has a row for each other entry, oldest first", () => {
    expect(
      csvOf(
        { kind: "charge", date: "2026-12-03", chargeType: "dp", amountPaise: 1593, security: { securityId: "ID1", symbol: "INFY" } },
        { kind: "charge", date: "2026-12-03", chargeType: "account", amountPaise: 5, security: null },
        { kind: "cash", date: "2026-12-02", direction: "withdrawn", amountPaise: 100 },
        { kind: "cash", date: "2026-12-01", direction: "added", amountPaise: 12_345_678 },
      ),
    ).toBe(
      [
        HEADER,
        "4,2026-12-01,Cash added,,,,,,,,,,,,,,,,,123456.78",
        "3,2026-12-02,Cash taken out,,,,,,,,,,,,,,,,,-1.00",
        "1,2026-12-03,DP charge,INFY,ID1,,,,,,,,,,,,,,,-15.93",
        "2,2026-12-03,Account fee,,,,,,,,,,,,,,,,,-0.05",
        "",
      ].join("\r\n"),
    );
  });

  it("keeps what was paid to the bank out of the cash", () => {
    const security = { securityId: "ID1", symbol: "INFY" };
    expect(
      csvOf(
        { kind: "dividend", date: "2026-12-01", security, amountPaise: 25_050 },
        { kind: "shareChange", date: "2026-12-02", security, changeType: "bonus", quantityBefore: 5, quantityAfter: 7, fractionPaise: 6_000 },
        { kind: "dismissedAction", date: "2026-12-03", security, actionType: "rights" },
      ),
    ).toBe(
      [
        HEADER,
        "1,2026-12-01,Dividend,INFY,ID1,,,,,,,,,,,,,,250.50,0.00",
        "2,2026-12-02,Bonus: 5 became 7,INFY,ID1,,,,,,,,,,,,,,60.00,0.00",
        "3,2026-12-03,Rights issue dismissed,INFY,ID1,,,,,,,,,,,,,,,0.00",
        "",
      ].join("\r\n"),
    );
  });

  it("quotes a value that would break a row", () => {
    const security = { securityId: "ID1", symbol: 'A,"B"' };
    expect(csvOf({ kind: "charge", date: "2026-12-03", chargeType: "dp", amountPaise: 1, security })).toContain('"A,""B""",ID1');
  });
});
