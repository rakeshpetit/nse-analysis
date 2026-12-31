import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("companies/:symbol", "routes/company.tsx"),
  route("screens", "routes/screens.tsx"),
  route("screens/:slug", "routes/screen.tsx"),
  route("screens/:slug/backtest", "routes/backtest.tsx"),
  route("market-health", "routes/market-health.tsx"),
  route("portfolio", "routes/portfolio.tsx"),
  route("portfolio/entries/:id", "routes/portfolio-entry.tsx"),
] satisfies RouteConfig;
