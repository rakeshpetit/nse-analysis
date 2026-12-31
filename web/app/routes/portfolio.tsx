import { Form, Link, redirect } from "react-router";
import { localDateAndTime } from "../dates";
import { EntryDescription } from "../EntryDescription";
import { ExportButton } from "../ExportButton";
import { formatDay, formatQuantity } from "../format";
import { formatPaise } from "../money";
import { cashChangePaise, workOutPortfolio } from "../portfolio";
import { requirePortfolioPath } from "../portfolioAccess.server";
import { createPortfolioFile, openPortfolioFile, type Entry } from "../portfolioFile.server";
import type { Route } from "./+types/portfolio";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

export function loader() {
  const file = requirePortfolioPath();
  const portfolio = openPortfolioFile(file);
  if (!portfolio) return { missingFile: file };
  try {
    const entries = portfolio.entries();
    const { cashPaise, held, cashByDate } = workOutPortfolio(entries.map((e) => e.content));
    entries.sort((a, b) => b.content.date.localeCompare(a.content.date) || b.id - a.id);
    const { lastExportedAt, hasUnexportedChanges } = portfolio.exportState();
    return {
      missingFile: null,
      entries,
      cashPaise,
      held,
      cashByDate,
      lastExportedText: lastExportedAt && formatLocalTime(lastExportedAt),
      hasUnexportedChanges,
    };
  } finally {
    portfolio.close();
  }
}

/** On the server, so that the page doesn't depend on the browser's time zone. */
function formatLocalTime(timestamp: string): string {
  const { date, time } = localDateAndTime(new Date(timestamp));
  return `${formatDay(date)}, ${time}`;
}

export function action() {
  const file = requirePortfolioPath();
  try {
    createPortfolioFile(file);
  } catch (error) {
    // Already started, by a second click or another tab.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return redirect("/portfolio");
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? "Portfolio" : "Not Found" }];
}

export default function PortfolioPage({ loaderData }: Route.ComponentProps) {
  if (loaderData.missingFile !== null) return <StartPortfolio file={loaderData.missingFile} />;
  const { entries, cashPaise, held, cashByDate, lastExportedText, hasUnexportedChanges } = loaderData;

  return (
    <main className="page">
      <p>
        <Link to="/">← Home</Link>
      </p>
      <h1>Portfolio</h1>
      <p className={styles.cash}>
        Cash <strong className={cashPaise < 0 ? styles.belowZero : undefined}>{formatPaise(cashPaise)}</strong>
      </p>
      <CashWarning cashByDate={cashByDate} />
      <p>
        Add: <Link to="/portfolio/entries/new?kind=trades">a day’s trades</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=cash">cash added or taken out</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=charge">another charge</Link>
      </p>
      <Backup lastExportedText={lastExportedText} hasUnexportedChanges={hasUnexportedChanges} />
      {held.length > 0 && (
        <>
          <h2>Held</h2>
          <table className={tableStyles.table}>
            <thead>
              <tr>
                <th>Symbol</th>
                <th className={tableStyles.num}>Quantity</th>
              </tr>
            </thead>
            <tbody>
              {held.map((h) => (
                <tr key={h.securityId} className={styles.row}>
                  <td>{h.symbol}</td>
                  <td className={tableStyles.num}>{formatQuantity(h.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <h2>Entries</h2>
      {entries.length === 0 ? (
        <p>None yet. Start with the cash you added.</p>
      ) : (
        <Entries entries={entries} cashByDate={cashByDate} />
      )}
    </main>
  );
}

function StartPortfolio({ file }: { file: string }) {
  return (
    <main className="page">
      <h1>Portfolio</h1>
      <p>
        There is no file at <code>{file}</code>.
      </p>
      <p>
        If you already have a Portfolio, <Link to="/portfolio/import">import its file</Link> or put it back there. A new
        one starts empty.
      </p>
      <Form method="post">
        <button type="submit">Start a new Portfolio</button>
      </Form>
    </main>
  );
}

function Backup({ lastExportedText, hasUnexportedChanges }: { lastExportedText: string | null; hasUnexportedChanges: boolean }) {
  return (
    <>
      {hasUnexportedChanges && (
        <p className={styles.warning} role="alert">
          {lastExportedText === null
            ? "This Portfolio has never been exported, so there is no backup of it."
            : `Entries have been added, changed or deleted since the last export on ${lastExportedText}.`}{" "}
          Export it and keep the file somewhere safe, such as Google Drive.
        </p>
      )}
      <div className={styles.backup}>
        <ExportButton />
        <a href="/portfolio/entries.csv" download>
          Export as CSV
        </a>
        <Link to="/portfolio/import">Import</Link>
        <span className={styles.lastExported}>
          {lastExportedText === null ? "Never exported" : `Last exported ${lastExportedText}`}
        </span>
      </div>
    </>
  );
}

function CashWarning({ cashByDate }: { cashByDate: Map<string, number> }) {
  const below = [...cashByDate].filter(([, paise]) => paise < 0);
  if (below.length === 0) return null;
  const [lowestDate, lowest] = below.reduce((a, b) => (b[1] < a[1] ? b : a));
  return (
    <p className={styles.warning} role="alert">
      Cash went below zero on {formatDay(below[0]![0])}
      {below.length > 1 && `, and was lowest on ${formatDay(lowestDate)}`} ({formatPaise(lowest)}). An entry may be
      missing or wrong: check them against your broker’s statement.
    </p>
  );
}

function Entries({ entries, cashByDate }: { entries: Entry[]; cashByDate: Map<string, number> }) {
  return (
    <div className={tableStyles.scroll}>
      <table className={tableStyles.table}>
        <thead>
          <tr>
            <th>Date</th>
            <th>What</th>
            <th className={tableStyles.num}>Cash in or out</th>
            <th className={tableStyles.num}>Cash that evening</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {entries.map(({ id, content }) => {
            const cashThatEvening = cashByDate.get(content.date)!;
            return (
              <tr key={id} className={styles.row}>
                <td>{formatDay(content.date)}</td>
                <td>
                  <EntryDescription content={content} />
                </td>
                <td className={tableStyles.num}>{formatPaise(cashChangePaise(content))}</td>
                <td className={`${tableStyles.num} ${cashThatEvening < 0 ? styles.belowZero : ""}`}>
                  {formatPaise(cashThatEvening)}
                </td>
                <td>
                  <Link to={`/portfolio/entries/${id}`}>Edit</Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
