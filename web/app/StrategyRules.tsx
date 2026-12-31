import styles from "./routes/portfolio.module.css";
import type { describeStrategy } from "./strategy";

export function StrategyRules({ rules }: { rules: ReturnType<typeof describeStrategy> }) {
  return (
    <dl className={styles.rules}>
      {rules.map(({ label, text }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
