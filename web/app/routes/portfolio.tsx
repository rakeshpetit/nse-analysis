import { Form, Link, redirect } from "react-router";
import { corporateActions, getDb, navMarket, portfolioMarket } from "../data.server";
import { EntryDescription } from "../EntryDescription";
import { ExportButton } from "../ExportButton";
import { formatDay, formatLocalTime, formatQuantity } from "../format";
import { formatPaise } from "../money";
import { CorporateActionsToCheck } from "../CorporateActionsToCheck";
import { pendingActions } from "../pendingActions";
import { cashChangePaise, corporateActionLabel, type OutdatedAction } from "../portfolio";
import { requirePortfolioPath } from "../portfolioAccess.server";
import { createPortfolioFile, openPortfolioFile, type Entry, type ExportState } from "../portfolioFile.server";
import { firstCashDate, ownedSecurityIds, portfolioPerformance } from "../portfolioPerformance";
import { PortfolioHoldings } from "../PortfolioHoldings";
import { portfolioNav } from "../portfolioNav";
import { PortfolioNavSection } from "../PortfolioNavSection";
import { PortfolioSummary } from "../PortfolioSummary";
import type { Route } from "./+types/portfolio";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

export async function loader() {
  const file = requirePortfolioPath();
  const portfolio = openPortfolioFile(file);
  if (!portfolio) return { missingFile: file };
  let entries: Entry[];
  let exportState: ExportState;
  try {
    entries = portfolio.entries();
    exportState = portfolio.exportState();
  } finally {
    portfolio.close();
  }

  const contents = entries.map((e) => e.content);
  const securityIds = ownedSecurityIds(contents);
  const cashDate = firstCashDate(contents);
  const firstEntryDate = contents.map((c) => c.date).sort()[0];
  const [market, actions, marketForNav] = await Promise.all([
    portfolioMarket(getDb(), securityIds, cashDate),
    corporateActions(getDb(), securityIds),
    cashDate === null || firstEntryDate === undefined ? null : navMarket(getDb(), securityIds, firstEntryDate),
  ]);
  entries.sort((a, b) => b.content.date.localeCompare(a.content.date) || b.id - a.id);
  const { lastExportedAt, hasUnexportedChanges } = exportState;
  return {
    missingFile: null,
    entries,
    ...portfolioPerformance(contents, market),
    nav: marketForNav && portfolioNav(contents, marketForNav),
    pendingActions: pendingActions(contents, actions),
    lastExportedText: lastExportedAt && formatLocalTime(lastExportedAt),
    hasUnexportedChanges,
  };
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
  const { entries, cashByDate, lastExportedText, hasUnexportedChanges } = loaderData;

  return (
    <main className="page wide">
      <p>
        <Link to="/">← Home</Link>
      </p>
      <h1>Portfolio</h1>
      {entries.length > 0 && <PortfolioSummary performance={loaderData} />}
      {entries.length > 0 && <PortfolioNavSection nav={loaderData.nav} />}
      <CashWarning cashByDate={cashByDate} />
      <OutdatedActions actions={loaderData.outdatedActions} />
      <CorporateActionsToCheck actions={loaderData.pendingActions} />
      <p>
        Add: <Link to="/portfolio/entries/new?kind=trades">a day’s trades</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=cash">cash added or taken out</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=charge">another charge</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=dividend">a dividend</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=shareChange">a split, bonus or consolidation</Link> ·{" "}
        <Link to="/portfolio/entries/new?kind=demerger">a demerger</Link>
      </p>
      <p>
        <Link to="/portfolio/plans">Strategy and Rebalance Plans</Link>
      </p>
      <Backup lastExportedText={lastExportedText} hasUnexportedChanges={hasUnexportedChanges} />
      <PortfolioHoldings
        held={loaderData.held}
        sold={loaderData.sold}
        priceDate={loaderData.priceDate}
        pendingActions={loaderData.pendingActions}
      />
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
            : `This Portfolio has changed since the last export on ${lastExportedText}.`}{" "}
          Export it and keep the file somewhere safe, such as Google Drive.
        </p>
      )}
      <div className={styles.backup}>
        <ExportButton />
        <a href="/portfolio/entries.csv" download>
          Export as CSV
        </a>
        <Link to="/portfolio/import">Import</Link>
        <span className={styles.aside}>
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
      missing or wrong: check them against your broker’s statement. Until they are right, the returns and NAV can be far off.
    </p>
  );
}

function OutdatedActions({ actions }: { actions: OutdatedAction[] }) {
  return actions.map(({ content, held }) => {
    const { date, security, quantityBefore } = content;
    const type = content.kind === "demerger" ? "demerger" : content.changeType;
    const receivedId = content.kind === "demerger" ? content.received.securityId : "";
    return (
      <p key={`${security.securityId} ${date} ${type} ${receivedId}`} className={styles.warning} role="alert">
        The {corporateActionLabel(type).toLowerCase()} of {security.symbol} on {formatDay(date)} was recorded for{" "}
        {formatQuantity(quantityBefore)} shares, but its entries now add up to {formatQuantity(held)} before it. What it
        gave is worked out in proportion: open that entry below, check the quantity against your demat, and save it.
      </p>
    );
  });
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
