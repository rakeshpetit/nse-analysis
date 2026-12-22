import { useMemo } from "react";
import { Link } from "react-router";
import { getDb, marketHealth, type MarketHealthDay } from "../data.server";
import { formatDay, formatPercent, formatQuantity } from "../format";
import { MarketChart, type MarketSeries } from "../MarketChart";
import { parseRange } from "../ranges";
import { RangeNav } from "../RangeNav";
import type { Route } from "./+types/market-health";
import styles from "./market-health.module.css";

type Measure = Exclude<keyof MarketHealthDay, "date">;

const AVERAGES = [
  { measure: "pctAboveMa20", label: "MA 20", color: "--series-1" },
  { measure: "pctAboveMa50", label: "MA 50", color: "--series-2" },
  { measure: "pctAboveMa100", label: "MA 100", color: "--series-3" },
  { measure: "pctAboveMa200", label: "MA 200", color: "--series-4" },
] as const;

const formatShare = (value: number | null) => (value === null ? "–" : formatPercent(value));
const formatShareAxis = (value: number) => `${value.toFixed(0)}%`;
// Declines are drawn below zero, but are still a count.
const formatCount = (value: number) => formatQuantity(Math.abs(value));

export async function loader({ request }: Route.LoaderArgs) {
  const range = parseRange(new URL(request.url).searchParams.get("range"));
  return { ...(await marketHealth(getDb(), range)), range };
}

export function meta() {
  return [{ title: "Market Health" }];
}

export default function MarketHealthPage({ loaderData }: Route.ComponentProps) {
  const { days, range } = loaderData;
  const latest = days.at(-1);

  const charts = useMemo(() => {
    const line = (measure: Measure, label: string, color: string): MarketSeries => ({
      label,
      color,
      shape: "line",
      values: days.map((d) => d[measure]),
    });
    return {
      dates: days.map((d) => d.date),
      averages: AVERAGES.map((a) => line(a.measure, a.label, a.color)),
      moves: [
        { label: "Advances", color: "--up", shape: "bar", values: days.map((d) => d.advances) },
        { label: "Declines", color: "--down", shape: "bar", values: days.map((d) => -d.declines) },
      ] satisfies MarketSeries[],
      returns: [line("pctPositiveReturn", "Positive 1-year return", "--accent")],
    };
  }, [days]);

  return (
    <main className="page">
      <p>
        <Link to="/">← Top 30 Securities</Link>
      </p>
      <h1>Market Health</h1>
      {!latest ? (
        <p>
          No Factors yet. Run <code>yarn build</code>
        </p>
      ) : (
        <>
          <p className={styles.asOf}>
            {formatDay(latest.date)} · {formatQuantity(latest.securityCount)} Securities with a Median Turnover of at
            least ₹1 crore
          </p>
          <dl className={styles.measures}>
            {AVERAGES.map((a) => (
              <div key={a.measure}>
                <dt>Above {a.label}</dt>
                <dd>{formatShare(latest[a.measure])}</dd>
              </div>
            ))}
            <div>
              <dt>Advances</dt>
              <dd>{formatQuantity(latest.advances)}</dd>
            </div>
            <div>
              <dt>Declines</dt>
              <dd>{formatQuantity(latest.declines)}</dd>
            </div>
            <div>
              <dt>Positive 1-year return</dt>
              <dd>{formatShare(latest.pctPositiveReturn)}</dd>
            </div>
          </dl>
          <RangeNav range={range} />
          <MarketChart
            title="Securities above their moving averages"
            dates={charts.dates}
            series={charts.averages}
            format={formatShareAxis}
          />
          <MarketChart title="Advances and declines" dates={charts.dates} series={charts.moves} format={formatCount} />
          <MarketChart
            title="Securities with a positive 1-year return"
            dates={charts.dates}
            series={charts.returns}
            format={formatShareAxis}
          />
        </>
      )}
    </main>
  );
}
