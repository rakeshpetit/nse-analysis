import { Link } from "react-router";
import { SCREENS } from "../screens";

export function meta() {
  return [{ title: "Screens" }];
}

export default function Screens() {
  return (
    <main className="page">
      <p>
        <Link to="/">Top 30 Securities</Link>
      </p>
      <h1>Screens</h1>
      <ul>
        {SCREENS.map((s) => (
          <li key={s.slug}>
            <Link to={`/screens/${s.slug}`}>{s.name}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
