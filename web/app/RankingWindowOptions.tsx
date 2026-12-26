import { RANKING_WINDOWS } from "./screens";

export function RankingWindowOptions() {
  return (
    <>
      {RANKING_WINDOWS.map((months) => (
        <option key={months} value={months}>
          {months} months
        </option>
      ))}
    </>
  );
}
