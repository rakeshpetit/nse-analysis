import { ColorType, type DeepPartial, type TimeChartOptions } from "lightweight-charts";

/** The current value of one of root.css's colour properties. */
export function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function chartLayoutOptions(): DeepPartial<TimeChartOptions> {
  const line = cssColor("--line");
  return {
    layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: cssColor("--muted") },
    grid: { vertLines: { color: line }, horzLines: { color: line } },
    rightPriceScale: { borderColor: line },
    timeScale: { borderColor: line },
  };
}

/** Calls `restyle` when the colour scheme changes; returns how to stop. */
export function onColorSchemeChange(restyle: () => void): () => void {
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  scheme.addEventListener("change", restyle);
  return () => scheme.removeEventListener("change", restyle);
}
