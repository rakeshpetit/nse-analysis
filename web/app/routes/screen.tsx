import { data, Form, Link, redirect } from "react-router";
import { DatePicker } from "../DatePicker";
import { getDb, screenResult } from "../data.server";
import { formatCrore, formatDay, formatPercent, formatPositiveDays, formatPrice, formatRatio, formatTurnover } from "../format";
import {
  ABOVE_MA_PARAM,
  applyLimitParams,
  changedFilterParams,
  filtersOf,
  parseShownCount,
  SCREEN_SHOWN_COUNTS,
  SCREENS,
  showsAveragedSharpe,
} from "../screens";
import type { Route } from "./+types/screen";
import styles from "./screen.module.css";
import tableStyles from "./table.module.css";
import { MaFilterOptions } from "../MaFilterOptions";

export async function loader({ params, request }: Route.LoaderArgs) {
  const screen = SCREENS.find((s) => s.slug === params.slug);
  if (!screen) throw data(null, { status: 404, statusText: "Not Found" });

  const { searchParams } = new URL(request.url);
  const shownCount = parseShownCount(searchParams.get("show"));
  if (shownCount === undefined) throw data(null, { status: 404, statusText: "Not Found" });

  const adjusted = applyLimitParams(screen, searchParams);
  if (!adjusted) throw data(null, { status: 404, statusText: "Not Found" });
  const path = `/screens/${screen.slug}`;
  // The form submits every limit, changed or not.
  if (adjusted.redundantParams.length > 0) {
    for (const param of adjusted.redundantParams) searchParams.delete(param);
    throw redirect(`${path}?${searchParams}`);
  }

  const date = searchParams.get("date") ?? undefined;
  const result = await screenResult(getDb(), adjusted.screen, date);
  if (!result) throw data(null, { status: 404, statusText: "Not Found" });

  const filters = filtersOf(adjusted.screen);
  const filterParams = changedFilterParams(adjusted.screen, searchParams);
  searchParams.delete(ABOVE_MA_PARAM);
  for (const { min, max } of filters) {
    searchParams.delete(min.param);
    searchParams.delete(max.param);
  }

  return {
    name: screen.name,
    backtestPath: `${path}/backtest?${filterParams}`,
    aboveMa: adjusted.screen.aboveMa ?? "",
    filters,
    resetTo: adjusted.isChanged ? `${path}?${searchParams}` : null,
    showsAveragedColumn: showsAveragedSharpe(screen),
    tradingDays: result.tradingDays,
    tradeDate: result.tradeDate,
    shownCount,
    passingCount: result.securities.length,
    securities: result.securities.slice(0, shownCount),
    symbolsMissingValue: result.symbolsMissingValue,
  };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData?.name ?? "Screen" }];
}

export default function ScreenPage({ loaderData }: Route.ComponentProps) {
  const { name, showsAveragedColumn, tradingDays, tradeDate, shownCount, passingCount, securities } = loaderData;
  const { symbolsMissingValue, filters, aboveMa, resetTo, backtestPath } = loaderData;
  const limitedCount =
    filters.filter((f) => f.min.value !== undefined || f.max.value !== undefined).length + (aboveMa === "" ? 0 : 1);
  const reset = resetTo !== null && <Link to={resetTo}>Reset to the fixed Screen</Link>;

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
            className={styles.layout}
            onChange={(e) => {
              // requestSubmit, unlike useSubmit, holds back a non-numeric limit.
              // The calendar's month and year choices have no name.
              if (e.target instanceof HTMLSelectElement && e.target.name) e.currentTarget.requestSubmit();
            }}
          >
            <details className={styles.filters}>
              <summary>Filters ({limitedCount})</summary>
              <fieldset>
                <legend>Close above</legend>
                <select key={aboveMa} name={ABOVE_MA_PARAM} aria-label="Close above" defaultValue={aboveMa}>
                  <MaFilterOptions />
                </select>
              </fieldset>
              {filters.map(({ key, label, min, max }) => (
                <fieldset key={key}>
                  <legend>{label}</legend>
                  {[min, max].map(({ param, value }, i) => (
                    <input
                      // Keyed so that a reset or back navigation replaces what was typed.
                      key={`${param}:${value}`}
                      type="number"
                      step="any"
                      name={param}
                      aria-label={`${i === 0 ? "Min" : "Max"} ${label}`}
                      placeholder={i === 0 ? "Min" : "Max"}
                      defaultValue={value}
                    />
                  ))}
                </fieldset>
              ))}
              <div className={styles.actions}>
                <button type="submit">Apply</button>
                {reset}
              </div>
            </details>
            <div className={styles.controls}>
              {/* Keyed so that back and forward navigation resets the choice shown. */}
              <DatePicker
                key={tradeDate}
                label="Trading Day"
                name="date"
                defaultValue={tradeDate}
                tradingDays={tradingDays}
                className={styles.tradingDay}
                submitOnPick
                fallback={
                  <select name="date" defaultValue={tradeDate}>
                    {tradingDays.map((day) => (
                      <option key={day} value={day}>
                        {formatDay(day)}
                      </option>
                    ))}
                  </select>
                }
              />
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
              <Link to={backtestPath}>Backtest this Screen</Link>
            </div>
            <div className={styles.results}>
              {resetTo !== null && (
                <p>
                  Filters differ from {name}’s own. {reset}
                </p>
              )}
              {symbolsMissingValue.length > 0 && (
                <p>Left out for having no value to filter on: {symbolsMissingValue.join(", ")}</p>
              )}
              <div className={tableStyles.scroll}>
                <table className={tableStyles.table}>
                  <thead>
                    <tr>
                      <th className={tableStyles.num}>#</th>
                      <th>Symbol</th>
                      <th>Name</th>
                      <th>Series</th>
                      <th className={tableStyles.num}>Market Cap</th>
                      <th className={tableStyles.num}>Absolute Return 1y</th>
                      {showsAveragedColumn && <th className={tableStyles.num}>Averaged Sharpe Return</th>}
                      <th className={tableStyles.num}>Sharpe Return 1y</th>
                      <th className={tableStyles.num}>Beta</th>
                      <th className={tableStyles.num}>Volatility 1y</th>
                      <th className={tableStyles.num}>Positive Days 1y</th>
                      <th className={tableStyles.num}>Circuit Hits 1y</th>
                      <th className={tableStyles.num}>Median Turnover 1y</th>
                      <th className={tableStyles.num}>Distance from 52-week High</th>
                      <th className={tableStyles.num}>MA 200</th>
                      <th className={tableStyles.num}>Close</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securities.map((s) => (
                      <tr key={s.symbol} className={tableStyles.row}>
                        <td className={tableStyles.num}>{s.rank}</td>
                        <td>
                          <Link
                            to={`/companies/${encodeURIComponent(s.symbol)}?end=${tradeDate}`}
                            className={tableStyles.link}
                          >
                            {s.symbol}
                          </Link>
                        </td>
                        <td>{s.name}</td>
                        <td>{s.series}</td>
                        <td className={tableStyles.num}>{s.marketCapCr === null ? "–" : formatCrore(s.marketCapCr)}</td>
                        <td className={tableStyles.num}>{formatPercent(s.absoluteReturn)}</td>
                        {showsAveragedColumn && (
                          <td className={tableStyles.num}>{formatRatio(s.averagedSharpeReturn)}</td>
                        )}
                        <td className={tableStyles.num}>{formatRatio(s.sharpeReturn)}</td>
                        <td className={tableStyles.num}>{formatRatio(s.beta)}</td>
                        <td className={tableStyles.num}>{formatPercent(s.volatility)}</td>
                        <td className={tableStyles.num}>{formatPositiveDays(s.positiveDays)}</td>
                        <td className={tableStyles.num}>{s.circuitHits ?? "–"}</td>
                        <td className={tableStyles.num}>
                          {s.medianTurnoverCr === null ? "–" : formatTurnover(s.medianTurnoverCr)}
                        </td>
                        <td className={tableStyles.num}>
                          {s.below52wHigh === null ? "–" : formatPercent(s.below52wHigh)}
                        </td>
                        <td className={tableStyles.num}>{s.ma200 === null ? "–" : formatPrice(s.ma200)}</td>
                        <td className={tableStyles.num}>{formatPrice(s.close)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Form>
        </>
      )}
    </main>
  );
}
