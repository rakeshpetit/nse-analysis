import { data } from "react-router";
import { withPortfolio } from "../portfolioAccess.server";
import { portfolioDownload } from "../portfolioDownload.server";
import { ENTRY_VERSION_COUNT_FIELD, ENTRY_VERSION_COUNT_HEADER } from "../portfolioExport";
import type { Route } from "./+types/portfolio-export";

export function loader() {
  return withPortfolio((portfolio) => {
    const now = new Date();
    const { bytes, entryVersionCount } = portfolio.exportCopy(now);
    const response = portfolioDownload(bytes, { extension: "sqlite", type: "application/vnd.sqlite3", now });
    response.headers.set(ENTRY_VERSION_COUNT_HEADER, String(entryVersionCount));
    return response;
  });
}

/** Posted once the browser has the whole file, so that a failed download doesn't count as a backup. */
export function action({ request }: Route.ActionArgs) {
  return withPortfolio(async (portfolio) => {
    const entryVersionCount = (await request.formData()).get(ENTRY_VERSION_COUNT_FIELD);
    if (typeof entryVersionCount !== "string" || !/^\d{1,9}$/.test(entryVersionCount)) {
      throw data(null, { status: 400, statusText: "Bad Request" });
    }
    portfolio.recordExport(new Date(), Number(entryVersionCount));
    return new Response(null, { status: 204 });
  });
}
