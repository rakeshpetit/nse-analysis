import { changeDirection, formatChange } from "./format";
import tableStyles from "./routes/table.module.css";

export function Change({ pct }: { pct: number | null }) {
  return <span className={tableStyles[changeDirection(pct)]}>{formatChange(pct)}</span>;
}
