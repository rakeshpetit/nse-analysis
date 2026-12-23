import { chromeHttp } from "./chromeHttp";
import { CHROME_PATH } from "./config";
import type { Http } from "./fetch";

/** A request that takes longer than this fails, so one hung connection cannot stall the whole run. */
const TIMEOUT_MS = 30_000;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  Accept: "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.nseindia.com/",
};

/** NSE's `/api/` refuses other clients. This page redirects to the host that then answers from inside it. */
const API_PAGE_URL = "https://www.nseindia.com/companies-listing/corporate-filings-actions";
const API_PAGE_SETTLE_MS = 10_000;

/** The real HTTP layer: `/api/` through Chrome, everything else directly with a browser-like User-Agent. */
export function nseHttp(): Http {
  const api = chromeHttp({ pageUrl: API_PAGE_URL, chromePath: CHROME_PATH, settleMs: API_PAGE_SETTLE_MS });
  return async (url) => {
    if (new URL(url).pathname.startsWith("/api/")) return api(url);
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
  };
}
