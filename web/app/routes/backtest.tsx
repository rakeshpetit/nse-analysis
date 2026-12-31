import { useMemo, type MouseEvent } from "react";
import { data, Form, Link, redirect } from "react-router";
import { heldUntil, runBacktest, type Backtest, type BacktestMonth, type BacktestNote, type SkipReason } from "../backtest";
import { parseBacktestSettings } from "../backtestSettings";
import { EXIT_ABOVE_MA_PARAM, exitParamOf, parseExitLimits, type ParsedExitLimits } from "../exitLimits";
import { DatePicker } from "../DatePicker";
import { backtestMarket, benchmarkCloses, factorDays, firstMarketCapDay, getDb } from "../data.server";
import {
  changeDirection,
  formatChange,
  formatDay,
  formatHeldQuantity,
  formatMonth,
  formatPercent,
  formatPrice,
  formatRupees,
} from "../format";
import { MarketChart, type MarketSeries } from "../MarketChart";
import { MaFilterOptions } from "../MaFilterOptions";
import { RankingWindowOptions } from "../RankingWindowOptions";
import {
  ABOVE_MA_PARAM,
  applyLimitParams,
  changedFilterParams,
  filtersOf,
  hasMarketCapLimit,
  RANKING_WINDOW_PARAM,
  SCREENS,
  type Filter,
} from "../screens";
import type { Route } from "./+types/backtest";
import styles from "./backtest.module.css";
import measureStyles from "./market-health.module.css";
import tableStyles from "./table.module.css";

const NAMED_SKIPS = 10;
const FIRST_PURCHASE_ID = "first-purchase";

export async function loader({ params, request }: Route.LoaderArgs) {
  const screen = SCREENS.find((s) => s.slug === params.slug);
  if (!screen) throw data(null, { status: 404, statusText: "Not Found" });

  const { searchParams } = new URL(request.url);
  const adjusted = applyLimitParams(screen, searchParams);
  if (!adjusted) throw data(null, { status: 404, statusText: "Not Found" });

  const db = getDb();
  const days = (await factorDays(db)).reverse();
  const filterParams = changedFilterParams(screen, searchParams);
  const screenPath = `/screens/${screen.slug}`;
  const settingParams = new URLSearchParams(searchParams);
  for (const param of filterParams.keys()) settingParams.delete(param);
  const exits = parseExitLimits(adjusted.screen, searchParams);
  const page = {
    name: screen.name,
    screenPath: `${screenPath}?${filterParams}`,
    resetPath: `${screenPath}/backtest?${settingParams}`,
    isChanged: adjusted.isChanged,
    aboveMa: adjusted.screen.aboveMa ?? "",
    rankingWindow: adjusted.screen.rankingWindow ?? null,
    entryFilters: filtersOf(adjusted.screen),
    exits,
    limitParams: [...filterParams].filter(
      ([param]) => param !== ABOVE_MA_PARAM && param !== RANKING_WINDOW_PARAM,
    ),
    changedSettings: [
      ...(adjusted.screen.rankingWindow === screen.rankingWindow
        ? []
        : [`time period ${adjusted.screen.rankingWindow} months`]),
      ...(adjusted.screen.aboveMa === screen.aboveMa
        ? []
        : [adjusted.screen.aboveMa ? `close above MA ${adjusted.screen.aboveMa}` : "moving average filter removed"]),
      ...filtersOf(adjusted.screen).flatMap(({ label, min, max }) =>
        [min, max].flatMap(({ param }, i) => {
          const value = filterParams.get(param);
          return value === null ? [] : [`${label} ${i === 0 ? "min" : "max"} ${value === "" ? "removed" : value}`];
        }),
      ),
    ],
  };
  const marketCapsFrom = hasMarketCapLimit(adjusted.screen) ? ((await firstMarketCapDay(db)) ?? undefined) : undefined;
  const parsed = parseBacktestSettings(searchParams, days, marketCapsFrom);
  if (!parsed) return { ...page, parsed, backtest: null };

  // The form submits every setting, changed or not.
  const redundantParams = [...adjusted.redundantParams, ...parsed.redundantParams, ...exits.redundantParams];
  if (redundantParams.length > 0) {
    for (const param of redundantParams) searchParams.delete(param);
    throw redirect(`${screenPath}/backtest?${searchParams}`);
  }

  const { settings } = parsed;
  if (!settings || exits.errors.length > 0) return { ...page, parsed, backtest: null };

  const rankingDay = days[days.indexOf(settings.startDay) - 1]!;
  const benchmark = await benchmarkCloses(db, rankingDay, settings.endDay);
  const backtest = await runBacktest(backtestMarket(db, adjusted.screen, exits.exitLimits), settings, days, benchmark);
  return { ...page, parsed, backtest };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? `Backtest · ${loaderData.name}` : "Backtest" }];
}

export default function BacktestPage({ loaderData }: Route.ComponentProps) {
  const { name, screenPath, resetPath, isChanged, aboveMa, limitParams, changedSettings, parsed, backtest } =
    loaderData;
  const { rankingWindow, entryFilters, exits } = loaderData;
  const errors = [...(parsed?.errors ?? []), ...exits.errors];

  return (
    <main className="page wide">
      <p>
        <Link to={screenPath}>← {name}</Link>
      </p>
      <h1>Backtest · {name}</h1>
      {parsed === null ? (
        <p>
          Not enough Factors yet. Run <code>yarn build</code>
        </p>
      ) : (
        <>
          {isChanged && (
            <p>
              Settings differ from {name}’s own: {changedSettings.join(", ")}.{" "}
              <Link to={resetPath}>Reset to the fixed Screen</Link>
            </p>
          )}
          {/* Keyed so that back and forward navigation resets what was typed. */}
          <Form
            key={JSON.stringify([parsed.entered, exits.entered, aboveMa, rankingWindow])}
            method="get"
            className={styles.settings}
          >
            {limitParams.map(([param, value]) => (
              <input key={param} type="hidden" name={param} value={value} />
            ))}
            <DatePicker
              label="Start date"
              name="start"
              defaultValue={parsed.entered.start}
              tradingDays={parsed.tradableDays}
              className={styles.field}
              fallback={<input type="date" name="start" defaultValue={parsed.entered.start} />}
            />
            <DatePicker
              label="End date"
              name="end"
              defaultValue={parsed.entered.end}
              tradingDays={parsed.tradableDays}
              className={styles.field}
              fallback={<input type="date" name="end" defaultValue={parsed.entered.end} />}
            />
            <label>
              Number of stocks
              <input className={styles.count} type="number" name="stocks" defaultValue={parsed.entered.stocks} />
            </label>
            <label>
              Seed (₹)
              <input className={styles.seed} type="number" step="any" name="seed" defaultValue={parsed.entered.seed} />
            </label>
            <label title="At each Rebalance, a Holding above this share of the Backtest’s value is sold down to it. Empty never trims.">
              Trim Limit (%)
              <input
                className={styles.count}
                type="number"
                step="any"
                name="trimLimit"
                placeholder="None"
                defaultValue={parsed.entered.trimLimit}
              />
            </label>
            {rankingWindow !== null && (
              <label>
                Time period
                <select name={RANKING_WINDOW_PARAM} defaultValue={rankingWindow}>
                  <RankingWindowOptions />
                </select>
              </label>
            )}
            <label>
              Close above
              <select name={ABOVE_MA_PARAM} defaultValue={aboveMa}>
                <MaFilterOptions />
              </select>
            </label>
            <button type="submit">Run</button>
            <ExitRules exitRank={parsed.entered.exitRank} exits={exits} entryFilters={entryFilters} aboveMa={aboveMa} />
          </Form>
          {errors.length > 0 && (
            <ul className={styles.errors} role="alert">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          )}
          {backtest && <Result backtest={backtest} />}
        </>
      )}
    </main>
  );
}

interface ExitRulesProps {
  exitRank: string;
  exits: ParsedExitLimits;
  entryFilters: Filter[];
  aboveMa: number | string;
}

function ExitRules({ exitRank, exits: { entered }, entryFilters, aboveMa }: ExitRulesProps) {
  const setCount = Object.keys(entered).length;
  const copyEntry = ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    const fields = currentTarget.form!.elements;
    const fill = (name: string, value: string) => {
      (fields.namedItem(name) as HTMLInputElement | HTMLSelectElement).value = value;
    };
    // The entry choice in this same form may have been changed since the last run.
    fill(EXIT_ABOVE_MA_PARAM, (fields.namedItem(ABOVE_MA_PARAM) as HTMLSelectElement).value);
    for (const { param, value } of entryFilters.flatMap(({ min, max }) => [min, max])) {
      fill(exitParamOf(param), String(value ?? ""));
    }
  };

  return (
    <details className={styles.exitRules} open={setCount > 0}>
      <summary>
        Exit rules ({exitRank === "" ? "no Exit Rank" : `Exit Rank ${exitRank}`}
        {setCount > 0 && `, ${setCount} ${setCount === 1 ? "limit" : "limits"}`})
      </summary>
      <p className={styles.limits}>
        A Holding is sold at a Rebalance when it breaks any of these. An empty one never sells. The Screen’s own filters
        only decide what is bought. <button type="button" onClick={copyEntry}>Same as entry</button>
      </p>
      <div className={styles.exitFields}>
        <label>
          Exit Rank
          <input type="number" name="exitRank" defaultValue={exitRank} />
        </label>
        <label>
          Sell if not above
          <select name={EXIT_ABOVE_MA_PARAM} defaultValue={entered[EXIT_ABOVE_MA_PARAM] ?? ""}>
            <MaFilterOptions />
          </select>
          <span>Entry: {aboveMa === "" ? "none" : `MA ${aboveMa}`}</span>
        </label>
        {entryFilters.map(({ key, label, min, max }) => (
          <fieldset key={key}>
            <legend>{label}</legend>
            <div>
              {[min, max].map(({ param }, i) => (
                <input
                  key={param}
                  type="number"
                  step="any"
                  name={exitParamOf(param)}
                  aria-label={`Exit ${i === 0 ? "min" : "max"} ${label}`}
                  placeholder={i === 0 ? "Min" : "Max"}
                  defaultValue={entered[exitParamOf(param)]}
                />
              ))}
            </div>
            <span>Entry: {describeEntry(min.value, max.value)}</span>
          </fieldset>
        ))}
      </div>
    </details>
  );
}

function describeEntry(min: number | undefined, max: number | undefined): string {
  const bounds = [min !== undefined && `min ${min}`, max !== undefined && `max ${max}`].filter(Boolean);
  return bounds.length === 0 ? "none" : bounds.join(", ");
}

function Change({ pct }: { pct: number | null }) {
  return <span className={tableStyles[changeDirection(pct)]}>{formatChange(pct)}</span>;
}

function Result({ backtest }: { backtest: Backtest }) {
  const { days, values, benchmarkValues, months } = backtest;
  const series = useMemo<MarketSeries[]>(
    () => [
      { label: "Backtest", color: "--series-1", shape: "line", values },
      { label: "NIFTY 50", color: "--series-2", shape: "line", values: benchmarkValues },
    ],
    [values, benchmarkValues],
  );
  const startingCount = months[0]!.bought.length;
  const until = heldUntil(backtest);
  const chartSearch: ChartSearch = (symbol, boughtOn) => `?start=${boughtOn}&end=${until(symbol, boughtOn)}`;

  return (
    <>
      <p className={measureStyles.asOf}>
        {formatDay(days[0]!)} to {formatDay(days.at(-1)!)}
        {startingCount > 0 && (
          <>
            {" · "}
            <a
              href={`#${FIRST_PURCHASE_ID}`}
              onClick={() => document.getElementById(FIRST_PURCHASE_ID)?.setAttribute("open", "")}
            >
              See the {startingCount === 1 ? "starting stock" : `${startingCount} starting stocks`}
            </a>
          </>
        )}
      </p>
      <dl className={measureStyles.measures}>
        <Measure label="Final value">{formatRupees(backtest.finalValue)}</Measure>
        <Measure label="Return">
          <Change pct={backtest.returnPct} />
        </Measure>
        <Measure label="NIFTY 50 return">
          <Change pct={backtest.benchmarkReturnPct} />
        </Measure>
        <Measure label="Worst fall">{formatPercent(backtest.worstFallPct)}</Measure>
        <Measure label="Largest Holding">
          {backtest.largestHolding === null
            ? "–"
            : `${backtest.largestHolding.symbol}, ${formatPercent(backtest.largestHolding.share)} on ${formatDay(backtest.largestHolding.day)}`}
        </Measure>
        <Measure label="Trades">{backtest.tradeCount}</Measure>
        <Measure label="Sales at a profit">
          {backtest.profitableSalesPct === null ? "–" : `${backtest.profitableSalesPct.toFixed(0)}%`}
        </Measure>
      </dl>
      <p className={styles.limits}>
        The history starts in January 2021, after the 2020 crash, so a good result here is not proof that a Screen
        works. A Holding that stops trading for good is sold at its last close, without any shares received in a merger.
        Trading costs, taxes and dividends are ignored.
      </p>
      <MarketChart title="Value at each day’s close" dates={days} series={series} format={formatRupees} />
      <h2>Months</h2>
      {months.map((month, i) => (
        // Keyed by the whole run so that a new one opens only its first month.
        <Month key={`${days[0]}:${days.at(-1)}:${month.day}`} month={month} isFirst={i === 0} chartSearch={chartSearch} />
      ))}
    </>
  );
}

function Measure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The company page's dates for the time one purchase was held. */
type ChartSearch = (symbol: string, boughtOn: string) => string;

interface MonthProps {
  month: BacktestMonth;
  isFirst: boolean;
  chartSearch: ChartSearch;
}

function Month({ month, isFirst, chartSearch }: MonthProps) {
  const { day, sold, trimmed, bought, held, notes } = month;
  return (
    <details id={isFirst ? FIRST_PURCHASE_ID : undefined} className={styles.month} open={isFirst}>
      <summary>
        <span className={styles.monthName}>
          {formatMonth(day)}
          {isFirst && " · First purchase"}
        </span>
        <span>{formatRupees(month.value)}</span>
        <span>
          Return <Change pct={month.returnPct} />
        </span>
        <span>
          NIFTY 50 <Change pct={month.benchmarkReturnPct} />
        </span>
        <span>
          {sold.length} sold, {trimmed.length > 0 && `${trimmed.length} trimmed, `}
          {bought.length} bought
        </span>
        <span>Cash {formatRupees(month.cash)}</span>
      </summary>
      {notes.length > 0 && (
        <ul className={styles.notes}>
          {notes.map((note, i) => (
            <li key={i}>
              {formatDay(note.day)}: {describeNote(note)}
            </li>
          ))}
        </ul>
      )}
      {sold.length > 0 && (
        <Table
          title={`Sold (${sold.length})`}
          headings={["Symbol", "Reason", "Sold on", "Bought on"]}
          numericHeadings={["Rank then", "Rank now", "Bought at", "Sold at", "Quantity", "Gain", "Gain %"]}
          rows={sold.map((s) => ({
            symbol: s.symbol,
            chartSearch: chartSearch(s.symbol, s.boughtOn),
            cells: [s.reason, formatDay(s.day), formatDay(s.boughtOn)],
            numbers: [
              s.rankWhenBought,
              s.rank ?? "–",
              formatPrice(s.boughtAt),
              formatPrice(s.price),
              s.quantity === s.boughtQuantity
                ? formatHeldQuantity(s.quantity)
                : `${formatHeldQuantity(s.quantity)} (was ${formatHeldQuantity(s.boughtQuantity)})`,
              formatRupees(s.gain),
              <Change pct={s.gainPct} />,
            ],
          }))}
        />
      )}
      {trimmed.length > 0 && (
        <Table
          title={`Trimmed (${trimmed.length})`}
          headings={["Symbol", "Name", "Trimmed on", "Bought on"]}
          numericHeadings={["Share before", "Share after", "Bought at", "Sold at", "Quantity", "Amount", "Gain", "Gain %"]}
          rows={trimmed.map((t) => ({
            symbol: t.symbol,
            chartSearch: chartSearch(t.symbol, t.boughtOn),
            cells: [t.name, formatDay(t.day), formatDay(t.boughtOn)],
            numbers: [
              formatPercent(t.shareBefore),
              formatPercent(t.shareAfter),
              formatPrice(t.boughtAt),
              formatPrice(t.price),
              formatHeldQuantity(t.quantity),
              formatRupees(t.amount),
              formatRupees(t.gain),
              <Change pct={t.gainPct} />,
            ],
          }))}
        />
      )}
      {bought.length > 0 && (
        <Table
          title={`Bought (${bought.length})`}
          headings={["Symbol", "Name", "Bought on"]}
          numericHeadings={["Rank", "Price", "Quantity", "Amount"]}
          rows={bought.map((b) => ({
            symbol: b.symbol,
            chartSearch: chartSearch(b.symbol, b.day),
            cells: [b.name, formatDay(b.day)],
            numbers: [b.rank, formatPrice(b.price), formatHeldQuantity(b.quantity), formatRupees(b.amount)],
          }))}
        />
      )}
      <Table
        title={`Held after the trades on ${formatDay(day)}, at that day’s close (${held.length})`}
        headings={["Symbol", "Name", "Bought on"]}
        numericHeadings={["Rank", "Bought at", "Quantity", "Value", "Share", "Gain so far"]}
        rows={held.map((h) => ({
          symbol: h.symbol,
          chartSearch: chartSearch(h.symbol, h.boughtOn),
          cells: [
            [
              h.name,
              h.saleWaiting && "sale waiting",
              h.entryFailure && `fails entry: ${h.entryFailure}`,
              h.lastTradedOn && `last traded ${formatDay(h.lastTradedOn)}`,
            ]
              .filter(Boolean)
              .join(" · "),
            formatDay(h.boughtOn),
          ],
          numbers: [
            h.rank ?? "–",
            formatPrice(h.boughtAt),
            formatHeldQuantity(h.quantity),
            formatRupees(h.value),
            formatPercent(h.share),
            <Change pct={h.gainPct} />,
          ],
        }))}
      />
    </details>
  );
}

interface TableProps {
  title: string;
  headings: string[];
  numericHeadings: string[];
  rows: { symbol: string; chartSearch: string; cells: string[]; numbers: React.ReactNode[] }[];
}

function Table({ title, headings, numericHeadings, rows }: TableProps) {
  return (
    <>
      <h3>{title}</h3>
      <div className={tableStyles.scroll}>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              {headings.map((h) => (
                <th key={h}>{h}</th>
              ))}
              {numericHeadings.map((h) => (
                <th key={h} className={tableStyles.num}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ symbol, chartSearch, cells, numbers }) => (
              <tr key={symbol} className={tableStyles.row}>
                <td>
                  <Link to={`/companies/${encodeURIComponent(symbol)}${chartSearch}`} className={tableStyles.link}>
                    {symbol}
                  </Link>
                </td>
                {cells.map((cell, i) => (
                  <td key={i}>{cell}</td>
                ))}
                {numbers.map((number, i) => (
                  <td key={i} className={tableStyles.num}>
                    {number}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const SKIP_REASONS: Record<SkipReason, string> = {
  pastExitLimit: "already past an Exit Limit",
  locked: "locked at the upper price limit",
  notTraded: "not traded that day",
  tooDear: "one share costs more than a place’s money",
};

const ABOVE_TRIM_LIMIT_REASONS: Record<Extract<BacktestNote, { kind: "aboveTrimLimit" }>["reason"], string> = {
  locked: "locked at the lower price limit",
  notTraded: "not traded that day",
  lastShare: "one share alone is above it",
};

function describeNote(note: BacktestNote): string {
  switch (note.kind) {
    case "skipped": {
      const named = note.symbols.slice(0, NAMED_SKIPS).join(", ");
      const rest = note.symbols.length - NAMED_SKIPS;
      return `Skipped ${named}${rest > 0 ? ` and ${rest} more` : ""}: ${SKIP_REASONS[note.reason]}`;
    }
    case "placesEmpty":
      return `${note.count} of the places couldn’t be filled, so their share stays in cash`;
    case "saleDelayed":
      return `${note.symbol} couldn’t be sold: ${note.reason === "locked" ? "locked at the lower price limit" : "not traded that day"}`;
    case "saleCancelled":
      return `${note.symbol} was waiting to be sold but no longer breaks an exit rule, so it is kept`;
    case "aboveTrimLimit":
      return `${note.symbol} couldn’t be brought back to the Trim Limit: ${ABOVE_TRIM_LIMIT_REASONS[note.reason]}`;
    case "quantityChanged":
      return `${note.symbol} quantity ×${formatHeldQuantity(note.factor)} for a Corporate Action, ${formatHeldQuantity(note.from)} → ${formatHeldQuantity(note.to)} shares`;
  }
}
