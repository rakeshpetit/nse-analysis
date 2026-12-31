import { withPortfolio } from "../portfolioAccess.server";
import { portfolioCsv } from "../portfolioCsv";
import { portfolioDownload } from "../portfolioDownload.server";

export function loader() {
  return withPortfolio((portfolio) =>
    portfolioDownload(portfolioCsv(portfolio.entries()), {
      extension: "csv",
      type: "text/csv; charset=utf-8",
      now: new Date(),
    }),
  );
}
