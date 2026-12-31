import { useState, type FormEvent } from "react";
import { useRevalidator } from "react-router";
import { ENTRY_VERSION_COUNT_FIELD, ENTRY_VERSION_COUNT_HEADER, EXPORT_PATH } from "./portfolioExport";
import styles from "./routes/portfolio.module.css";

/** Long enough for the browser to have started saving it. */
const KEEP_DOWNLOAD_MS = 60_000;

export function ExportButton() {
  const { revalidate } = useRevalidator();
  const [status, setStatus] = useState<"idle" | "exporting" | "failed">("idle");

  async function exportFile(event: FormEvent) {
    event.preventDefault();
    setStatus("exporting");
    try {
      await downloadExport();
      setStatus("idle");
    } catch {
      setStatus("failed");
      return;
    }
    await revalidate();
  }

  return (
    <form action={EXPORT_PATH} onSubmit={exportFile} className={styles.export}>
      <button type="submit" disabled={status === "exporting"}>
        Export
      </button>
      {status === "failed" && (
        <span className={styles.errors} role="alert">
          The export failed. Try again.
        </span>
      )}
    </form>
  );
}

async function downloadExport(): Promise<void> {
  const response = await fetch(EXPORT_PATH);
  const fileName = /filename="(.+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
  const entryVersionCount = response.headers.get(ENTRY_VERSION_COUNT_HEADER);
  if (!response.ok || !fileName || entryVersionCount === null) throw new Error("No file was sent");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_DOWNLOAD_MS);

  const recorded = await fetch(EXPORT_PATH, {
    method: "POST",
    body: new URLSearchParams({ [ENTRY_VERSION_COUNT_FIELD]: entryVersionCount }),
  });
  if (!recorded.ok) throw new Error("The export wasn’t recorded");
}
