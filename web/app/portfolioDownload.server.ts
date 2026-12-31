import { localFileStamp } from "./dates";

interface Download {
  fileNamePrefix?: string;
  extension: string;
  type: string;
  now: Date;
}

/** A file to save, named with the date and time, e.g. `portfolio-2026-12-31-1830.sqlite`. */
export function portfolioDownload(body: BodyInit, { fileNamePrefix = "portfolio", extension, type, now }: Download) {
  return new Response(body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${fileNamePrefix}-${localFileStamp(now)}.${extension}"`,
      "Cache-Control": "no-store",
    },
  });
}
