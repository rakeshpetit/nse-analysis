import { MA_FILTER_DAYS } from "./screens";

export function MaFilterOptions() {
  return (
    <>
      <option value="">None</option>
      {MA_FILTER_DAYS.map((days) => (
        <option key={days} value={days}>
          MA {days}
        </option>
      ))}
    </>
  );
}
