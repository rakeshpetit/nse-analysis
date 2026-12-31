import { Change } from "./Change";
import { formatDay } from "./format";
import { Measure } from "./Measure";
import { formatPaise } from "./money";
import type { BenchmarkComparison, PortfolioPerformance, Returns } from "./portfolioPerformance";
import styles from "./routes/portfolio.module.css";
import tableStyles from "./routes/table.module.css";

export function PortfolioSummary({ performance }: { performance: PortfolioPerformance }) {
  const { priceDate, asOf, cashPaise, valuePaise, netPutInPaise, profitPaise, returns, benchmark, held } = performance;
  const unpriced = held.filter((h) => h.lastClose === null);
  const stale = held.filter((h) => h.isStale);

  return (
    <>
      <p className={tableStyles.asOf}>
        {priceDate === null ? "No prices are loaded" : `At the closes of ${formatDay(priceDate)}`}
        {asOf !== null && asOf !== priceDate && ` · Returns run to the last entry, ${formatDay(asOf)}`}
      </p>
      {unpriced.length > 0 && (
        <p className={styles.warning} role="alert">
          No close was found for {unpriced.map((h) => h.symbol).join(", ")}, so the value counts{" "}
          {unpriced.length === 1 ? "it" : "them"} at cost.
        </p>
      )}
      {stale.length > 0 && (
        <p className={styles.warning} role="alert">
          Valued at an older close:{" "}
          {stale.map((h) => `${h.symbol} (${formatDay(h.lastClose!.date)})`).join(", ")}.
        </p>
      )}
      <dl className={styles.measures}>
        <Measure label="Value, with cash">{formatPaise(valuePaise)}</Measure>
        <Measure label="Cash">
          <span className={cashPaise < 0 ? styles.belowZero : undefined}>{formatPaise(cashPaise)}</span>
        </Measure>
        <Measure label="Total profit">{formatPaise(profitPaise)}</Measure>
        <ReturnMeasures returns={returns} />
      </dl>
      <p className={styles.hint}>
        Returns are after costs, before capital gains tax. The yearly return (XIRR) counts money only from when it was
        added until it was taken out.
        {returns.plainPct !== null &&
          " Over less than a year it can mislead, so the plain return is shown too: the profit as a percentage of all the money added."}
        {returns.xirrPct === null &&
          " It is blank when it can’t be worked out, or when so little time has passed that it would mean nothing."}
      </p>
      <div className={styles.summary}>
        <section>
          <h2>Where the profit came from</h2>
          <Amounts
            rows={[
              { label: "Shares sold", paise: performance.realisedPaise },
              { label: "Shares still held", paise: performance.unrealisedPaise },
              { label: "Dividends and cash for fractions", paise: performance.paidToBankPaise },
              { label: "Charges not tied to a trade", paise: 0 - performance.separateChargesPaise },
            ]}
            total={{ label: "Total profit", paise: profitPaise }}
          />
          <p className={styles.hint}>Dividends and cash for fractions went to your bank, so they aren’t in the Portfolio’s cash.</p>
        </section>
        <section>
          <h2>Costs</h2>
          <Amounts
            rows={performance.costs}
            total={{ label: "Total costs", paise: performance.totalCostsPaise }}
          />
          <p className={styles.hint}>Already taken off the profit.</p>
        </section>
        <section>
          <h2>The same money in the NIFTY 50</h2>
          {benchmark === null ? (
            <p>Enter the cash you added to compare.</p>
          ) : (
            <Benchmark benchmark={benchmark} netPutInPaise={netPutInPaise} />
          )}
        </section>
      </div>
    </>
  );
}

function Benchmark({ benchmark, netPutInPaise }: { benchmark: BenchmarkComparison; netPutInPaise: number }) {
  switch (benchmark.kind) {
    case "noClose":
      return <p>There is no NIFTY 50 close on or before {formatDay(benchmark.date)}, when money moved.</p>;
    case "ranOut":
      return (
        <p>
          The NIFTY 50 would have been worth less than the money taken out on {formatDay(benchmark.date)}, so there is
          nothing to compare after that.
        </p>
      );
    case "invested": {
      const { valuePaise, profitPaise, returns, closeDate, isStale } = benchmark;
      return (
        <>
          <Amounts
            rows={[
              { label: "Added less taken out", paise: netPutInPaise },
              { label: "Value", paise: valuePaise },
            ]}
            total={{ label: "Profit", paise: profitPaise }}
          />
          <p>
            Yearly return <Change pct={returns.xirrPct} />
            {returns.plainPct !== null && (
              <>
                {" · Plain return "}
                <Change pct={returns.plainPct} />
              </>
            )}
          </p>
          <p className={styles.hint}>
            Added and taken out on the same dates, each at the last close by then. It has no costs or dividends.
            {isStale && ` Its latest close is from ${formatDay(closeDate)}.`}
          </p>
        </>
      );
    }
  }
}

function ReturnMeasures({ returns: { xirrPct, plainPct } }: { returns: Returns }) {
  return (
    <>
      <Measure label="Yearly return (XIRR)">
        <Change pct={xirrPct} />
      </Measure>
      {plainPct !== null && (
        <Measure label="Plain return">
          <Change pct={plainPct} />
        </Measure>
      )}
    </>
  );
}

interface AmountRow {
  label: string;
  paise: number;
}

function Amounts({ rows, total }: { rows: AmountRow[]; total: AmountRow }) {
  return (
    <dl className={styles.amounts}>
      {rows.map((row) => (
        <AmountPair key={row.label} {...row} />
      ))}
      <AmountPair {...total} className={styles.total} />
    </dl>
  );
}

function AmountPair({ label, paise, className }: AmountRow & { className?: string }) {
  return (
    <>
      <dt className={className}>{label}</dt>
      <dd className={className}>{formatPaise(paise)}</dd>
    </>
  );
}
