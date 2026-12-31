import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { EntryDescription } from "../EntryDescription";
import { getDb, securityIdOn, securitySymbols } from "../data.server";
import { todayInIndia } from "../dates";
import { formatDay, formatQuantity } from "../format";
import { formatPaise, paiseToText, percentToText, tradePriceToText } from "../money";
import { heldBeforeAction } from "../pendingActions";
import {
  cashChangePaise,
  CORPORATE_ACTIONS,
  DAY_CHARGES,
  quantityGiven,
  SEPARATE_CHARGES,
  SHARE_CHANGES,
  type EntryContent,
  type EntryKind,
} from "../portfolio";
import { notFound, withPortfolio } from "../portfolioAccess.server";
import type { Entry, PortfolioFile } from "../portfolioFile.server";
import { dayChargeField, ENTRY_KINDS, parseEntryForm, shownHeldFor } from "../portfolioForm";
import type { Route } from "./+types/portfolio-entry";
import styles from "./portfolio.module.css";

const NEW_ENTRY_ID = "new";
const SHOWN_VERSION_FIELD = "shownVersion";
const SYMBOLS_LIST_ID = "symbols";
const STARTING_TRADE_ROWS = 3;

const TITLES: Record<EntryKind, string> = {
  trades: "A day’s trades",
  cash: "Cash added or taken out",
  charge: "Another charge",
  dividend: "A dividend",
  shareChange: "A split, bonus or consolidation",
  demerger: "A demerger",
  dismissedAction: "A dismissed Corporate Action",
};

type Prefill = Partial<Record<string, string>>;

/** The entry in the URL: a saved one, or the kind of a new one. */
function findEntry(portfolio: PortfolioFile, id: string, request: Request) {
  if (id === NEW_ENTRY_ID) {
    const kind = ENTRY_KINDS.find((k) => k === new URL(request.url).searchParams.get("kind"));
    if (!kind) throw notFound();
    return { kind, saved: null };
  }
  const saved = /^\d{1,9}$/.test(id) ? portfolio.entry(Number(id)) : null;
  if (!saved) throw notFound();
  return { kind: saved.content.kind, saved };
}

/** Shares held before a saved Corporate Action, from the other entries as they are now. */
function heldBeforeSaved(portfolio: PortfolioFile, { id, content }: Entry): number | null {
  if (content.kind !== "shareChange" && content.kind !== "demerger") return null;
  const others = portfolio.entries().flatMap((e) => (e.id === id ? [] : [e.content]));
  const type = content.kind === "demerger" ? "demerger" : content.changeType;
  return heldBeforeAction(others, { securityId: content.security.securityId, exDate: content.date, type });
}

export function loader({ request, params }: Route.LoaderArgs) {
  return withPortfolio(async (portfolio) => {
    const { kind, saved } = findEntry(portfolio, params.id, request);
    const versions = saved ? portfolio.versions(saved.id) : [];
    return {
      kind,
      saved,
      shownVersion: versions.at(-1)?.recordedAt ?? null,
      earlierVersions: versions.slice(0, -1).reverse(),
      symbols: kind === "cash" ? [] : await securitySymbols(getDb()),
      today: todayInIndia(),
      heldNow: saved && heldBeforeSaved(portfolio, saved),
      /** What a link from a suggestion fills in for a new entry, by field. */
      prefill: Object.fromEntries(new URL(request.url).searchParams) as Prefill,
    };
  });
}

export function action({ request, params }: Route.ActionArgs) {
  return withPortfolio(async (portfolio) => {
    const { kind, saved } = findEntry(portfolio, params.id, request);
    const form = await request.formData();

    // The page may have been open since before an import, which can give this number to another entry.
    if (saved && form.get(SHOWN_VERSION_FIELD) !== portfolio.versions(saved.id).at(-1)!.recordedAt) {
      return data(
        { errors: ["This entry has changed since you opened it. Reload the page to see it as it is now."] },
        { status: 409 },
      );
    }

    let result;
    if (saved && form.get("intent") === "delete") {
      result = portfolio.delete(saved.id);
    } else {
      const otherContents = portfolio.entries().flatMap((e) => (e.id === saved?.id ? [] : [e.content]));
      const parsed = await parseEntryForm(kind, form, {
        today: todayInIndia(),
        findSecurityId: (symbol, date) => securityIdOn(getDb(), symbol, date),
        heldBefore: (securityId, exDate, type) => heldBeforeAction(otherContents, { securityId, exDate, type }),
      });
      if ("errors" in parsed) return data({ errors: parsed.errors }, { status: 400 });
      result = saved ? portfolio.edit(saved.id, parsed.content) : portfolio.add(parsed.content);
    }
    if ("refusal" in result) return data({ errors: [result.refusal] }, { status: 400 });
    return redirect("/portfolio");
  });
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? `${TITLES[loaderData.kind]} · Portfolio` : "Not Found" }];
}

export default function PortfolioEntryPage({ loaderData, actionData }: Route.ComponentProps) {
  const { kind, saved, shownVersion, earlierVersions, symbols, today, heldNow, prefill } = loaderData;
  const isSaving = useNavigation().state !== "idle";
  const content = saved?.content;

  return (
    <main className="page">
      <p>
        <Link to="/portfolio">← Portfolio</Link>
      </p>
      <h1>{TITLES[kind]}</h1>
      {actionData && (
        <ul className={styles.errors} role="alert">
          {actionData.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
      <Form key={saved?.id ?? kind} method="post" className={styles.entry}>
        {shownVersion && <input type="hidden" name={SHOWN_VERSION_FIELD} value={shownVersion} />}
        <label>
          {kind === "shareChange" || kind === "demerger" || kind === "dismissedAction" ? "Ex-date" : "Date"}
          <input type="date" name="date" required max={today} defaultValue={content?.date ?? prefill.date ?? today} />
        </label>
        {kind === "trades" && <TradesFields content={content?.kind === "trades" ? content : undefined} />}
        {kind === "charge" && <ChargeFields content={content?.kind === "charge" ? content : undefined} />}
        {kind === "cash" && <CashFields content={content?.kind === "cash" ? content : undefined} />}
        {kind === "dividend" && <DividendFields content={content?.kind === "dividend" ? content : undefined} />}
        {kind === "shareChange" && (
          <ShareChangeFields content={content?.kind === "shareChange" ? content : undefined} heldNow={heldNow} prefill={prefill} />
        )}
        {kind === "demerger" && (
          <DemergerFields content={content?.kind === "demerger" ? content : undefined} heldNow={heldNow} prefill={prefill} />
        )}
        {kind === "dismissedAction" && <DismissedActionFields content={content?.kind === "dismissedAction" ? content : undefined} />}
        <button type="submit" disabled={isSaving}>
          Save
        </button>
      </Form>
      <datalist id={SYMBOLS_LIST_ID}>
        {symbols.map(({ symbol, name }) => (
          <option key={symbol} value={symbol}>
            {name}
          </option>
        ))}
      </datalist>
      {saved && (
        <details className={styles.delete}>
          <summary>Delete this entry</summary>
          <Form method="post">
            {shownVersion && <input type="hidden" name={SHOWN_VERSION_FIELD} value={shownVersion} />}
            <p>Cash and quantities are worked out again without it. The file keeps a copy.</p>
            <button type="submit" name="intent" value="delete" disabled={isSaving}>
              Delete
            </button>
          </Form>
        </details>
      )}
      {earlierVersions.length > 0 && (
        <>
          <h2>Earlier versions</h2>
          <ul className={styles.versions}>
            {earlierVersions.map(({ recordedAt, content: earlier }) => (
              <li key={recordedAt}>
                {earlier && (
                  <>
                    {formatDay(earlier.date)}, {formatPaise(cashChangePaise(earlier))}:{" "}
                    <EntryDescription content={earlier} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}

type ContentOf<K extends EntryKind> = Extract<EntryContent, { kind: K }>;

function TradesFields({ content }: { content: ContentOf<"trades"> | undefined }) {
  const trades = content?.trades ?? [];
  const [rowCount, setRowCount] = useState(Math.max(trades.length, STARTING_TRADE_ROWS));

  return (
    <>
      <fieldset>
        <legend>Trades</legend>
        <p className={styles.hint}>Prices before charges, as on the contract note. Empty rows are ignored.</p>
        {Array.from({ length: rowCount }, (_, i) => {
          const trade = trades[i];
          const nameField = (field: string) => `Trade ${i + 1} ${field}`;
          return (
            <div key={i} className={styles.trade}>
              <select name="side" aria-label={nameField("side")} defaultValue={trade?.side ?? "buy"}>
                <option value="buy">Bought</option>
                <option value="sell">Sold</option>
              </select>
              <input
                name="symbol"
                aria-label={nameField("symbol")}
                placeholder="Symbol"
                list={SYMBOLS_LIST_ID}
                autoComplete="off"
                defaultValue={trade?.symbol}
              />
              <input
                name="quantity"
                aria-label={nameField("quantity")}
                placeholder="Quantity"
                inputMode="numeric"
                autoComplete="off"
                defaultValue={trade?.quantity}
              />
              <input
                name="price"
                aria-label={nameField("price")}
                placeholder="Price (₹)"
                inputMode="decimal"
                autoComplete="off"
                defaultValue={trade && tradePriceToText(trade.priceTenThousandths)}
              />
            </div>
          );
        })}
        <button type="button" onClick={() => setRowCount(rowCount + 1)}>
          Add a row
        </button>
      </fieldset>
      <fieldset>
        <legend>The day’s charges (₹)</legend>
        <p className={styles.hint}>As on the contract note, without the brackets.</p>
        <div className={styles.charges}>
          {DAY_CHARGES.map(({ type, label }) => {
            const paise = content?.charges[type];
            return (
              <label key={type}>
                {label}
                <input
                  name={dayChargeField(type)}
                  inputMode="decimal"
                  autoComplete="off"
                  defaultValue={paise === undefined ? undefined : paiseToText(paise)}
                />
              </label>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

function AmountField({ paise }: { paise: number | undefined }) {
  return (
    <label>
      Amount (₹)
      <input
        name="amount"
        required
        inputMode="decimal"
        autoComplete="off"
        defaultValue={paise === undefined ? undefined : paiseToText(paise)}
      />
    </label>
  );
}

function ChargeFields({ content }: { content: ContentOf<"charge"> | undefined }) {
  return (
    <>
      <label>
        Type
        <select name="chargeType" defaultValue={content?.chargeType}>
          {SEPARATE_CHARGES.map(({ type, label }) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <AmountField paise={content?.amountPaise} />
      <label>
        Symbol, if it was for one Security
        <input name="symbol" list={SYMBOLS_LIST_ID} autoComplete="off" defaultValue={content?.security?.symbol} />
      </label>
    </>
  );
}

function CashFields({ content }: { content: ContentOf<"cash"> | undefined }) {
  return (
    <>
      <label>
        Added or taken out
        <select name="direction" defaultValue={content?.direction}>
          <option value="added">Added</option>
          <option value="withdrawn">Taken out</option>
        </select>
      </label>
      <AmountField paise={content?.amountPaise} />
    </>
  );
}

function SymbolField({ label, name = "symbol", symbol }: { label: string; name?: string; symbol: string | undefined }) {
  return (
    <label>
      {label}
      <input name={name} required list={SYMBOLS_LIST_ID} autoComplete="off" defaultValue={symbol} />
    </label>
  );
}

function QuantityField({ label, name, quantity }: { label: string; name: string; quantity: number | string | undefined }) {
  return (
    <label>
      {label}
      <input name={name} required inputMode="numeric" autoComplete="off" defaultValue={quantity} />
    </label>
  );
}

function FractionField({ paise }: { paise: number | undefined }) {
  return (
    <label>
      Cash paid to your bank for a fraction of a share, if any (₹)
      <input name="fractionAmount" inputMode="decimal" autoComplete="off" defaultValue={paise ? paiseToText(paise) : undefined} />
    </label>
  );
}

function DividendFields({ content }: { content: ContentOf<"dividend"> | undefined }) {
  return (
    <>
      <p className={styles.hint}>
        It counts as profit, but not in the Portfolio’s cash, as it is paid to your bank. If you invest it, enter that as
        cash added too.
      </p>
      <SymbolField label="Symbol" symbol={content?.security.symbol} />
      <AmountField paise={content?.amountPaise} />
    </>
  );
}

interface CorporateActionFieldsProps<K extends EntryKind> {
  content: ContentOf<K> | undefined;
  /** Null for a new entry. */
  heldNow: number | null;
  prefill: Prefill;
}

/** So that a save is refused if the shares held have changed since the page was opened. */
function ShownHeldFields({ held, date, symbol }: { held: number | null; date: string | undefined; symbol: string | undefined }) {
  if (!held || !date || !symbol) return null;
  return (
    <>
      <input type="hidden" name="shownHeld" value={held} />
      <input type="hidden" name="shownHeldFor" value={shownHeldFor(date, symbol)} />
    </>
  );
}

function ShareChangeFields({ content, heldNow, prefill }: CorporateActionFieldsProps<"shareChange">) {
  const held = heldNow ?? (Number(prefill.shownHeld) || null);
  return (
    <>
      <p className={styles.hint}>
        {held ? `For the ${formatQuantity(held)} shares held before the ex-date. ` : "It changes the shares held before the ex-date. "}
        Check the new quantity in your demat. The total cost stays the same.
      </p>
      <ShownHeldFields held={held} date={content?.date ?? prefill.date} symbol={content?.security.symbol ?? prefill.symbol} />
      <SymbolField label="Symbol" symbol={content?.security.symbol ?? prefill.symbol} />
      <label>
        Type
        <select name="changeType" defaultValue={content?.changeType ?? prefill.changeType}>
          {SHARE_CHANGES.map(({ type, label }) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <QuantityField
        label="What those shares became"
        name="quantityAfter"
        quantity={content && heldNow ? quantityGiven(content, heldNow) : prefill.quantityAfter}
      />
      <label>
        For a bonus, the date the shares were allotted, if you know it. Tax counts them from then, or from the ex-date if this is empty
        <input type="date" name="allottedOn" defaultValue={content?.allottedOn} />
      </label>
      <FractionField paise={content?.fractionPaise} />
    </>
  );
}

function DemergerFields({ content, heldNow, prefill }: CorporateActionFieldsProps<"demerger">) {
  return (
    <>
      <p className={styles.hint}>
        The company says what part of the cost moves to the new shares, usually in a notice on its website. The total cost
        stays the same. The new company can only be entered once it has traded on NSE. If you received shares of several
        companies, enter each by itself with the same ex-date, and its percentage of the whole cost.
      </p>
      <ShownHeldFields held={heldNow} date={content?.date} symbol={content?.security.symbol} />
      <SymbolField label="Symbol of the company that demerged" symbol={content?.security.symbol ?? prefill.symbol} />
      <SymbolField label="Symbol of the shares received" name="receivedSymbol" symbol={content?.received.symbol} />
      <QuantityField label="Shares received" name="quantityReceived" quantity={content && heldNow ? quantityGiven(content, heldNow) : undefined} />
      <label>
        Part of the cost that moves to them (%)
        <input
          name="costMovedPct"
          required
          inputMode="decimal"
          autoComplete="off"
          defaultValue={content && percentToText(content.costMovedPctTenThousandths)}
        />
      </label>
      <FractionField paise={content?.fractionPaise} />
    </>
  );
}

function DismissedActionFields({ content }: { content: ContentOf<"dismissedAction"> | undefined }) {
  return (
    <>
      <p className={styles.hint}>Delete this entry to be asked about the Corporate Action again.</p>
      <SymbolField label="Symbol" symbol={content?.security.symbol} />
      <label>
        Type
        <select name="actionType" defaultValue={content?.actionType}>
          {CORPORATE_ACTIONS.map(({ type, label }) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
