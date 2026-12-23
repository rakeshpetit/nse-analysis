import { data, Form, Link, redirect } from "react-router";
import { getDb, screenResult } from "../data.server";
import { formatCrore, formatDay, formatPercent, formatPositiveDays, formatPrice, formatRatio } from "../format";
import {
  applyThresholdParams,
  parseShownCount,
  SCREEN_SHOWN_COUNTS,
  SCREENS,
  THRESHOLD_PARAMS,
  thresholdsOf,
} from "../screens";
import type { Route } from "./+types/screen";
import styles from "./table.module.css";

export async function loader({ params, request }: Route.LoaderArgs) {
  const screen = SCREENS.find((s) => s.slug === params.slug);
  if (!screen) throw data(null, { status: 404, statusText: "Not Found" });

  const { searchParams } = new URL(request.url);
  const shownCount = parseShownCount(searchParams.get("show"));
  if (shownCount === undefined) throw data(null, { status: 404, statusText: "Not Found" });

  const adjusted = applyThresholdParams(screen, searchParams);
  if (!adjusted) throw data(null, { status: 404, statusText: "Not Found" });
  const path = `/screens/${screen.slug}`;
  // The form submits every threshold, changed or not.
  if (adjusted.ownValueParams.length > 0) {
    for (const param of adjusted.ownValueParams) searchParams.delete(param);
    throw redirect(`${path}?${searchParams}`);
  }

  const date = searchParams.get("date") ?? undefined;
  const result = await screenResult(getDb(), adjusted.screen, date);
  if (!result) throw data(null, { status: 404, statusText: "Not Found" });

  for (const param of THRESHOLD_PARAMS) searchParams.delete(param);

  return {
    name: screen.name,
    thresholds: thresholdsOf(adjusted.screen),
    resetTo: adjusted.isChanged ? `${path}?${searchParams}` : null,
    showsAveragedColumns: screen.rankBy === "averagedSharpeReturn",
    tradingDays: result.tradingDays,
    tradeDate: result.tradeDate,
    shownCount,
    passingCount: result.securities.length,
    securities: result.securities.slice(0, shownCount),
    symbolsMissingBetaOrMarketCap: result.symbolsMissingBetaOrMarketCap,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.name ?? "Screen" }];
}

export default function ScreenPage({ loaderData }: Route.ComponentProps) {
  const { name, showsAveragedColumns, tradingDays, tradeDate, shownCount, passingCount, securities } = loaderData;
  const { symbolsMissingBetaOrMarketCap, thresholds, resetTo } = loaderData;

  return (
    <main className="page wide">
      <p>
        <Link to="/screens">Screens</Link>
      </p>
      {tradeDate === null ? (
        <>
          <h1>{name}</h1>
          <p>
            No Factors yet. Run <code>yarn build</code>
          </p>
        </>
      ) : (
        <>
          <h1>
            {name} · {formatDay(tradeDate)} · top {securities.length} of {passingCount} passing
          </h1>
          <Form
            method="get"
            onChange={(e) => {
              // requestSubmit, unlike useSubmit, holds back an empty or non-numeric threshold.
              if (e.target instanceof HTMLSelectElement) e.currentTarget.requestSubmit();
            }}
          >
            <label>
              Trading Day{" "}
              {/* Keyed so that back and forward navigation resets the choice shown. */}
              <select key={tradeDate} name="date" defaultValue={tradeDate}>
                {tradingDays.map((day) => (
                  <option key={day} value={day}>
                    {formatDay(day)}
                  </option>
                ))}
              </select>
            </label>{" "}
            <label>
              Show{" "}
              <select key={shownCount} name="show" defaultValue={shownCount}>
                {SCREEN_SHOWN_COUNTS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.thresholds}>
              {thresholds.map(({ param, label, value }) => (
                <label key={param}>
                  {label} <input key={value} type="number" step="any" required name={param} defaultValue={value} />
                </label>
              ))}
              <button type="submit">Apply</button>
            </div>
          </Form>
          {resetTo !== null && (
            <p>
              Thresholds differ from {name}’s own. <Link to={resetTo}>Reset to the fixed Screen</Link>
            </p>
          )}
          {symbolsMissingBetaOrMarketCap.length > 0 && (
            <p>Left out because Beta or Market Cap is missing: {symbolsMissingBetaOrMarketCap.join(", ")}</p>
          )}
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th className={styles.num}>#</th>
                  <th>Symbol</th>
                  <th>Name</th>
                  <th>Series</th>
                  <th className={styles.num}>Market Cap</th>
                  <th className={styles.num}>Absolute Return 1y</th>
                  {showsAveragedColumns && <th className={styles.num}>Averaged Sharpe Return</th>}
                  <th className={styles.num}>Sharpe Return 1y</th>
                  <th className={styles.num}>Beta</th>
                  <th className={styles.num}>Volatility 1y</th>
                  <th className={styles.num}>Positive Days 1y</th>
                  <th className={styles.num}>MA 200</th>
                  <th className={styles.num}>Close</th>
                  {showsAveragedColumns && <th className={styles.num}>Circuit Hits 1y</th>}
                </tr>
              </thead>
              <tbody>
                {securities.map((s) => (
                  <tr key={s.symbol} className={styles.row}>
                    <td className={styles.num}>{s.rank}</td>
                    <td>
                      <Link to={`/companies/${encodeURIComponent(s.symbol)}`} className={styles.link}>
                        {s.symbol}
                      </Link>
                    </td>
                    <td>{s.name}</td>
                    <td>{s.series}</td>
                    <td className={styles.num}>{s.marketCapCr === null ? "–" : formatCrore(s.marketCapCr)}</td>
                    <td className={styles.num}>{formatPercent(s.absoluteReturn)}</td>
                    {showsAveragedColumns && <td className={styles.num}>{formatRatio(s.averagedSharpeReturn)}</td>}
                    <td className={styles.num}>{formatRatio(s.sharpeReturn)}</td>
                    <td className={styles.num}>{formatRatio(s.beta)}</td>
                    <td className={styles.num}>{formatPercent(s.volatility)}</td>
                    <td className={styles.num}>{formatPositiveDays(s.positiveDays)}</td>
                    <td className={styles.num}>{s.ma200 === null ? "–" : formatPrice(s.ma200)}</td>
                    <td className={styles.num}>{formatPrice(s.close)}</td>
                    {showsAveragedColumns && <td className={styles.num}>{s.circuitHits ?? "–"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
