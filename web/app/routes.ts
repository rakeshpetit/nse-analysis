import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("companies/:symbol", "routes/company.tsx"),
  route("screens", "routes/screens.tsx"),
  route("screens/:slug", "routes/screen.tsx"),
  route("screens/:slug/backtest", "routes/backtest.tsx"),
  route("market-health", "routes/market-health.tsx"),
  route("portfolio", "routes/portfolio.tsx"),
  route("portfolio/export", "routes/portfolio-export.ts"),
  route("portfolio/entries.csv", "routes/portfolio-csv.ts"),
  route("portfolio/gains", "routes/portfolio-gains.tsx"),
  route("portfolio/gains.csv", "routes/portfolio-gains-csv.ts"),
  route("portfolio/import", "routes/portfolio-import.tsx"),
  route("portfolio/plans", "routes/portfolio-plans.tsx"),
  route("portfolio/plans/:id", "routes/portfolio-plan.tsx"),
  route("portfolio/entries/:id", "routes/portfolio-entry.tsx"),
] satisfies RouteConfig;
