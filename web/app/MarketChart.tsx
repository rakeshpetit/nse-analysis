import { useEffect, useRef, useState } from "react";
import styles from "./MarketChart.module.css";

const TOOLTIP_WIDTH_PX = 176;
const TOOLTIP_GAP_PX = 16;

export interface MarketSeries {
  label: string;
  /** A colour property of root.css. */
  color: string;
  shape: "line" | "bar";
  /** One per date; null leaves a gap. */
  values: (number | null)[];
}

interface Props {
  title: string;
  /** Trading Days, oldest first. */
  dates: string[];
  series: MarketSeries[];
  format: (value: number) => string;
}

/** One or more series over Trading Days, with a legend and a tooltip of the hovered day's values. */
export function MarketChart({ title, dates, series, format }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<{ index: number; left: number } | null>(null);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;

    // Loaded here so the server render never touches the DOM-only charting library.
    Promise.all([import("lightweight-charts"), import("./chartTheme")]).then(([library, theme]) => {
      if (cancelled) return;
      const { createChart, LineSeries, HistogramSeries } = library;
      const { chartLayoutOptions, cssColor, onColorSchemeChange } = theme;

      const chart = createChart(el, {
        ...chartLayoutOptions(),
        autoSize: true,
        localization: { priceFormatter: format },
      });
      const drawn = series.map(({ color, shape, values }) => {
        const options = { color: cssColor(color), priceLineVisible: false, lastValueVisible: false };
        const added =
          shape === "bar"
            ? chart.addSeries(HistogramSeries, options)
            : chart.addSeries(LineSeries, { ...options, lineWidth: 2 });
        added.setData(
          dates.map((time, i) => {
            const value = values[i];
            return value === null || value === undefined ? { time } : { time, value };
          }),
        );
        return { added, color };
      });
      chart.timeScale().fitContent();

      const indexByDate = new Map(dates.map((date, i) => [date, i]));
      chart.subscribeCrosshairMove((param) => {
        const index = typeof param.time === "string" ? indexByDate.get(param.time) : undefined;
        if (index === undefined || !param.point) return setHovered(null);
        const furthestLeft = el.clientWidth - TOOLTIP_WIDTH_PX;
        setHovered({ index, left: Math.max(0, Math.min(param.point.x + TOOLTIP_GAP_PX, furthestLeft)) });
      });

      const stopRestyling = onColorSchemeChange(() => {
        chart.applyOptions(chartLayoutOptions());
        for (const { added, color } of drawn) added.applyOptions({ color: cssColor(color) });
      });
      dispose = () => {
        stopRestyling();
        chart.remove();
      };
    }).catch((error: unknown) => console.error("Could not load the chart", error));

    return () => {
      cancelled = true;
      dispose?.();
      setHovered(null);
    };
  }, [dates, series, format]);

  const swatch = (color: string) => <i className={styles.swatch} style={{ background: `var(${color})` }} />;

  return (
    <section>
      <h2 className={styles.title}>{title}</h2>
      {series.length > 1 && (
        <ul className={styles.legend}>
          {series.map((s) => (
            <li key={s.label}>
              {swatch(s.color)}
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className={styles.wrap}>
        <div ref={container} className={styles.chart} />
        {hovered && (
          <dl className={styles.tooltip} style={{ left: hovered.left, width: TOOLTIP_WIDTH_PX }}>
            <dt>{dates[hovered.index]}</dt>
            {series.map((s) => {
              const value = s.values[hovered.index];
              return (
                <dd key={s.label}>
                  <span>
                    {swatch(s.color)}
                    {s.label}
                  </span>
                  {value === null || value === undefined ? "–" : format(value)}
                </dd>
              );
            })}
          </dl>
        )}
      </div>
    </section>
  );
}
