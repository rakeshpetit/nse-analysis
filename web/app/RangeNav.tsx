import { Link } from "react-router";
import { RANGES, type CompanyRange } from "./ranges";
import styles from "./RangeNav.module.css";

interface RangeNavProps {
  range: CompanyRange | undefined;
  ranges?: readonly CompanyRange[];
}

export function RangeNav({ range, ranges = RANGES }: RangeNavProps) {
  return (
    <nav className={styles.ranges} aria-label="Range">
      {ranges.map((r) => (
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
