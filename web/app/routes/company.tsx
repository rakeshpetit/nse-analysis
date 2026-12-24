import { data, Form, Link } from "react-router";
import { parseChartDates } from "../chartDates";
import { companyPrices, getDb, tradingDays } from "../data.server";
import { DatePicker } from "../DatePicker";
import { PriceChart } from "../PriceChart";
import { COMPANY_RANGES } from "../ranges";
import { RangeNav } from "../RangeNav";
import type { Route } from "./+types/company";
import styles from "./company.module.css";

export async function loader({ params, request }: Route.LoaderArgs) {
  const db = getDb();
  const days = await tradingDays(db);
  const chartDates = days.length > 0 ? parseChartDates(new URL(request.url).searchParams, days) : undefined;
  const prices = await companyPrices(db, params.symbol, chartDates?.shown);
  if (!prices) throw data("No Security trades under this symbol", { status: 404 });
  return { ...prices, chartDates, tradingDays: days };
}

export function meta({ params, data }: Route.MetaArgs) {
  return [{ title: `${data?.name ?? params.symbol} · Adjusted Price` }];
}

export default function Company({ loaderData }: Route.ComponentProps) {
  const { symbol, name, bars, chartDates, tradingDays } = loaderData;

  return (
    <main className="page">
      <p>
        <Link to="/">← Top 30 Securities</Link>
      </p>
      <h1>{name}</h1>
      {name !== symbol && <p className={styles.symbol}>{symbol}</p>}
      {chartDates && (
        <>
          <RangeNav range={chartDates.range} ranges={COMPANY_RANGES} />
          {/* Keyed so that a range button or back navigation resets the dates shown. */}
          <Form key={JSON.stringify(chartDates.entered)} method="get" preventScrollReset className={styles.dates}>
            {(["start", "end"] as const).map((name) => (
              <DatePicker
                key={name}
                label={name === "start" ? "Start date" : "End date"}
                name={name}
                defaultValue={chartDates.entered[name]}
                tradingDays={tradingDays}
                className={styles.field}
                fallback={<input type="date" name={name} defaultValue={chartDates.entered[name]} />}
              />
            ))}
            <button type="submit">Show</button>
          </Form>
        </>
      )}
      {chartDates?.error ? (
        <p className={styles.error} role="alert">
          {chartDates.error}
        </p>
      ) : bars.length === 0 ? (
        <p>No prices in this range.</p>
      ) : (
        <PriceChart bars={bars} />
      )}
      <p className={styles.note}>Adjusted close and volume, on today's share basis.</p>
    </main>
  );
}
