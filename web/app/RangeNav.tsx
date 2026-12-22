import { Link } from "react-router";
import { RANGES, type Range } from "./ranges";
import styles from "./RangeNav.module.css";

export function RangeNav({ range }: { range: Range }) {
  return (
    <nav className={styles.ranges} aria-label="Range">
      {RANGES.map((r) => (
        <Link
          key={r}
          to={`?range=${r}`}
          preventScrollReset
          replace
          className={styles.range}
          aria-current={r === range ? "true" : undefined}
        >
          {r}
        </Link>
      ))}
    </nav>
  );
}
