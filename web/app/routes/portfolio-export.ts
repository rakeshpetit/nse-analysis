import { data } from "react-router";
import { withPortfolio } from "../portfolioAccess.server";
import { portfolioDownload } from "../portfolioDownload.server";
import { SAVED_ROW_COUNT_FIELD, SAVED_ROW_COUNT_HEADER } from "../portfolioExport";
import type { Route } from "./+types/portfolio-export";

export function loader() {
  return withPortfolio((portfolio) => {
    const now = new Date();
    const { bytes, savedRowCount } = portfolio.exportCopy(now);
    const response = portfolioDownload(bytes, { extension: "sqlite", type: "application/vnd.sqlite3", now });
    response.headers.set(SAVED_ROW_COUNT_HEADER, String(savedRowCount));
    return response;
  });
}

/** Posted once the browser has the whole file, so that a failed download doesn't count as a backup. */
export function action({ request }: Route.ActionArgs) {
  return withPortfolio(async (portfolio) => {
    const savedRowCount = (await request.formData()).get(SAVED_ROW_COUNT_FIELD);
    if (typeof savedRowCount !== "string" || !/^\d{1,9}$/.test(savedRowCount)) {
      throw data(null, { status: 400, statusText: "Bad Request" });
    }
    portfolio.recordExport(new Date(), Number(savedRowCount));
    return new Response(null, { status: 204 });
  });
}
