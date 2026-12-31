import { withPortfolio } from "../portfolioAccess.server";
import { portfolioDownload } from "../portfolioDownload.server";
import { realisedGains } from "../realisedGains";
import { realisedGainsCsv } from "../realisedGainsCsv";

export function loader() {
  return withPortfolio((portfolio) =>
    portfolioDownload(realisedGainsCsv(realisedGains(portfolio.entries().map((e) => e.content))), {
      fileNamePrefix: "portfolio-gains",
      extension: "csv",
      type: "text/csv; charset=utf-8",
      now: new Date(),
    }),
  );
}
