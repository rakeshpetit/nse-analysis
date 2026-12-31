import { localFileStamp } from "./dates";

/** A file to save, named with the date and time, e.g. `portfolio-2026-12-31-1830.sqlite`. */
export function portfolioDownload(body: BodyInit, { extension, type, now }: { extension: string; type: string; now: Date }) {
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="portfolio-${localFileStamp(now)}.${extension}"`,
      "Cache-Control": "no-store",
    },
  });
}
