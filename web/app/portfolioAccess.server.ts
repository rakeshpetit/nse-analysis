import { data, redirect } from "react-router";
import { openPortfolioFile, portfolioPath, type PortfolioFile } from "./portfolioFile.server";

export const notFound = () => data(null, { status: 404, statusText: "Not Found" });

/** Every Portfolio loader and action goes through this, since the app has no login (ADR 0008). */
export function requirePortfolioPath(): string {
  const file = portfolioPath();
  if (file === null) throw notFound();
  return file;
}

export async function withPortfolio<T>(use: (portfolio: PortfolioFile) => T | Promise<T>): Promise<T> {
  const portfolio = openPortfolioFile(requirePortfolioPath());
  if (!portfolio) throw redirect("/portfolio");
  try {
    return await use(portfolio);
  } finally {
    portfolio.close();
  }
}
