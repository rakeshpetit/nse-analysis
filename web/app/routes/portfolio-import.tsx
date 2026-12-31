import { createHash } from "node:crypto";
import { useState } from "react";
import { data, Form, Link, useNavigation } from "react-router";
import { formatDay, formatQuantity } from "../format";
import { requirePortfolioPath } from "../portfolioAccess.server";
import {
  checkImport,
  describePortfolio,
  importPortfolio,
  type CurrentPortfolio,
  type PortfolioSummary,
} from "../portfolioImport.server";
import type { Route } from "./+types/portfolio-import";
import styles from "./portfolio.module.css";
import tableStyles from "./table.module.css";

export function loader() {
  return { current: describePortfolio(requirePortfolioPath()) };
}

export async function action({ request }: Route.ActionArgs) {
  const currentPath = requirePortfolioPath();
  const form = await request.formData();
  const chosen = form.get("file");
  if (!(chosen instanceof File) || chosen.name === "") return data({ error: "Choose a file" }, { status: 400 });

  const bytes = new Uint8Array(await chosen.arrayBuffer());
  const checked = checkImport(bytes);
  if ("refusal" in checked) return data({ error: checked.refusal }, { status: 400 });

  // The browser sends the file again to confirm, and it may have changed or be another one by then.
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (form.get("confirmedSha256") !== sha256) return { incoming: { ...checked.summary, sha256 } };
  return { imported: importPortfolio(currentPath, checked, new Date()) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData ? "Import · Portfolio" : "Not Found" }];
}

export default function PortfolioImportPage({ loaderData, actionData }: Route.ComponentProps) {
  const { imported, incoming, error } = { imported: null, incoming: null, error: null, ...actionData };
  return (
    <main className="page">
      <p>
        <Link to="/portfolio">← Portfolio</Link>
      </p>
      <h1>Import a Portfolio</h1>
      {imported ? (
        <Imported setAside={imported.setAside} />
      ) : (
        <ImportForm current={loaderData.current} incoming={incoming ?? null} error={error ?? null} />
      )}
    </main>
  );
}

function Imported({ setAside }: { setAside: string | null }) {
  return (
    <>
      <p role="status">The Portfolio was imported.</p>
      {setAside !== null && (
        <p>
          The one it replaced is kept at <code>{setAside}</code>.
        </p>
      )}
    </>
  );
}

interface ImportFormProps {
  current: CurrentPortfolio;
  incoming: (PortfolioSummary & { sha256: string }) | null;
  error: string | null;
}

function ImportForm({ current, incoming, error }: ImportFormProps) {
  const isSending = useNavigation().state !== "idle";
  const [choseAnother, setChoseAnother] = useState(false);
  const shown = choseAnother ? null : incoming;

  return (
    <>
      <p>Choose a file exported from a Portfolio. It replaces the whole Portfolio here: the two are never merged.</p>
      {error !== null && !choseAnother && (
        <p className={styles.errors} role="alert">
          {error}
        </p>
      )}
      <Form method="post" encType="multipart/form-data" className={styles.entry} onSubmit={() => setChoseAnother(false)}>
        <label>
          File
          <input type="file" name="file" required onChange={() => setChoseAnother(true)} />
        </label>
        {shown === null ? (
          <button type="submit" disabled={isSending}>
            Check the file
          </button>
        ) : (
          <>
            <Comparison current={current} incoming={shown} />
            {current !== null && <p>The file in use now is kept beside the new one, under a dated name.</p>}
            <button type="submit" name="confirmedSha256" value={shown.sha256} disabled={isSending}>
              {current === null ? "Import it" : "Replace the Portfolio"}
            </button>
          </>
        )}
      </Form>
    </>
  );
}

function Comparison({ current, incoming }: { current: CurrentPortfolio; incoming: PortfolioSummary }) {
  return (
    <table className={tableStyles.table}>
      <thead>
        <tr>
          <th />
          <th className={tableStyles.num}>Entries</th>
          <th>Latest entry</th>
        </tr>
      </thead>
      <tbody>
        <tr className={styles.row}>
          <th scope="row">In use now</th>
          {current === null || current === "unreadable" ? (
            <td colSpan={2}>{current === null ? "No Portfolio" : "Can’t be read"}</td>
          ) : (
            <SummaryCells summary={current} />
          )}
        </tr>
        <tr className={styles.row}>
          <th scope="row">Chosen file</th>
          <SummaryCells summary={incoming} />
        </tr>
      </tbody>
    </table>
  );
}

function SummaryCells({ summary: { entryCount, latestDate } }: { summary: PortfolioSummary }) {
  return (
    <>
      <td className={tableStyles.num}>{formatQuantity(entryCount)}</td>
      <td>{latestDate === null ? "–" : formatDay(latestDate)}</td>
    </>
  );
}
