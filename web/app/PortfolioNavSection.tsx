import { useMemo } from "react";
import { Change } from "./Change";
import { formatDay, formatPercent, formatPrice } from "./format";
import { MarketChart, type MarketSeries } from "./MarketChart";
import { Measure } from "./Measure";
import { formatPaise } from "./money";
import { STARTING_NAV, type OlderCloseUse, type PortfolioNav } from "./portfolioNav";
import styles from "./routes/portfolio.module.css";

export function PortfolioNavSection({ nav }: { nav: PortfolioNav | null }) {
  return (
    <section>
      <h2>NAV</h2>
      {nav === null ? <p>It starts once there are prices for a day on or after you first added cash.</p> : <Nav nav={nav} />}
    </section>
  );
}

function Nav({ nav }: { nav: PortfolioNav }) {
  const { startDay, days, navs, benchmarkNavs, yearlyReturnPct, olderCloses, leftOutPaise } = nav;
  const series = useMemo<MarketSeries[]>(
    () => [
      { label: "Portfolio NAV", color: "--series-1", shape: "line", values: navs },
      { label: "NIFTY 50", color: "--series-2", shape: "line", values: benchmarkNavs },
    ],
    [navs, benchmarkNavs],
  );

  return (
    <>
      <dl className={styles.measures}>
        <Measure label={`NAV on ${formatDay(days.at(-1)!)}`}>{formatPrice(nav.latest)}</Measure>
        <Measure label={`Return since ${formatDay(startDay)}`}>
          <Change pct={nav.returnPct} />
        </Measure>
        {yearlyReturnPct !== null && (
          <Measure label="Return per year">
            <Change pct={yearlyReturnPct} />
          </Measure>
        )}
        <Measure label="NIFTY 50 return">
          <Change pct={nav.benchmarkReturnPct} />
        </Measure>
        <Measure label="Worst Drawdown">{formatPercent(nav.worstDrawdownPct)}</Measure>
      </dl>
      <p className={styles.hint}>
        The NAV starts at {STARTING_NAV} and leaves out when you added or took out money, so it shows how well the
        Portfolio itself was run. The XIRR above shows what your own money earned, which also depends on when you added
        it. The NAV is after costs and includes dividends; the NIFTY 50 has neither.
      </p>
      {nav.hasLaterEntries && (
        <p className={styles.hint}>Entries after {formatDay(days.at(-1)!)} count from the next day with prices.</p>
      )}
      {leftOutPaise !== 0 && (
        <p className={styles.warning} role="alert">
          The NAV leaves out {formatPaise(leftOutPaise)} of profit from days when the Portfolio had no money in it.
        </p>
      )}
      {benchmarkNavs.includes(null) && (
        <p className={styles.hint}>The NIFTY 50 line is missing where there is no close for it.</p>
      )}
      <MarketChart title={`NAV at each day’s close, from ${STARTING_NAV}`} dates={days} series={series} format={formatPrice} />
      {olderCloses.length > 0 && <OlderCloses uses={olderCloses} />}
    </>
  );
}

function OlderCloses({ uses }: { uses: OlderCloseUse[] }) {
  return (
    <details>
      <summary>On some days the NAV used an older close, or the cost of a Holding with none</summary>
      <ul>
        {uses.map(({ symbol, from, to, closeDate }) => (
          <li key={`${symbol} ${from}`}>
            {symbol}, {from === to ? formatDay(from) : `${formatDay(from)} to ${formatDay(to)}`}:{" "}
            {closeDate === null ? "at cost" : `at the close of ${formatDay(closeDate)}`}
          </li>
        ))}
      </ul>
    </details>
  );
}
