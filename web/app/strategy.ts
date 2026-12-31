import { BACKTEST_PARAMS, rebalanceSettingsOf, type RebalanceSettings } from "./backtestSettings";
import { EXIT_ABOVE_MA_PARAM, exitParamOf, parseExitLimits, type ExitLimits } from "./exitLimits";
import { ABOVE_MA_PARAM, applyLimitParams, filtersOf, RANKING_WINDOW_PARAM, SCREENS, type Screen } from "./screens";

/**
 * A Portfolio's rules in full, so that a later change to a Screen or a default in code doesn't
 * change them (ADR 0006). The Portfolio file stores this as JSON.
 */
export interface Strategy extends RebalanceSettings {
  /** The link it came from, without its host, dates and seed. */
  backtestPath: string;
  screen: Screen;
  exitLimits: ExitLimits;
}

const IGNORED_PARAMS = ["start", "end", "seed"];

export function parseStrategyLink(link: string): { strategy: Strategy } | { errors: string[] } {
  // The base lets a link be pasted without its host.
  const url = URL.parse(link.trim(), "http://localhost");
  const slug = url && /^\/screens\/([^/]+)\/backtest\/?$/.exec(url.pathname)?.[1];
  if (!url || !slug) return { errors: ["Paste the link of a Backtest page, such as …/screens/sharpe-momentum/backtest?stocks=20."] };
  const fixedScreen = SCREENS.find((s) => s.slug === slug);
  if (!fixedScreen) return { errors: [`There is no Screen called ${slug}.`] };

  const { searchParams } = url;
  for (const param of IGNORED_PARAMS) searchParams.delete(param);
  const known = knownParams(fixedScreen);
  const unknown = [...new Set(searchParams.keys())].filter((param) => !known.has(param));
  if (unknown.length > 0) {
    return { errors: unknown.map((param) => `The link has a setting this app doesn’t know: ${param}.`) };
  }
  const adjusted = applyLimitParams(fixedScreen, searchParams);
  if (!adjusted) return { errors: ["One of the link’s filters isn’t a value it can take."] };

  const { rules, errors: ruleErrors } = rebalanceSettingsOf(searchParams);
  const exits = parseExitLimits(adjusted.screen, searchParams);
  const errors = [...ruleErrors, ...exits.errors];
  if (errors.length > 0) return { errors };
  const search = searchParams.toString();
  return {
    strategy: {
      backtestPath: `/screens/${slug}/backtest${search && `?${search}`}`,
      screen: structuredClone(adjusted.screen),
      exitLimits: exits.exitLimits,
      ...rules,
    },
  };
}

function knownParams(screen: Screen): Set<string> {
  const limitParams = filtersOf(screen).flatMap(({ min, max }) => [min.param, max.param]);
  return new Set([
    ...BACKTEST_PARAMS,
    ...(screen.rankingWindow === undefined ? [] : [RANKING_WINDOW_PARAM]),
    ABOVE_MA_PARAM,
    EXIT_ABOVE_MA_PARAM,
    ...limitParams,
    ...limitParams.map(exitParamOf),
  ]);
}

export function describeStrategy({ screen, exitLimits, stockCount, exitRank, trimLimit }: Strategy): { label: string; text: string }[] {
  const keeps = [
    ...(exitRank === null ? [] : [`rank up to ${exitRank}`]),
    "a place in the Universe",
    ...describeLimits({ ...screen, limits: exitLimits.limits, aboveMa: exitLimits.aboveMa }),
  ];
  return [
    { label: "Screen", text: screen.rankingWindow ? `${screen.name}, ${screen.rankingWindow} months` : screen.name },
    { label: "Stocks", text: String(stockCount) },
    { label: "Series", text: screen.series.join(", ") },
    { label: "Buys only with", text: describeLimits(screen).join(" · ") || "no filters" },
    { label: "Keeps only with", text: keeps.join(" · ") },
    { label: "Trim Limit", text: trimLimit === null ? "None" : `${trimLimit}%` },
  ];
}

function describeLimits(screen: Screen): string[] {
  return [
    ...(screen.aboveMa ? [`close above MA ${screen.aboveMa}`] : []),
    ...filtersOf(screen).flatMap(({ label, min, max }) => [
      ...(min.value === undefined ? [] : [`${label} min ${min.value}`]),
      ...(max.value === undefined ? [] : [`${label} max ${max.value}`]),
    ]),
  ];
}
