type Props = { active: boolean };
export function Card({ active }: Props) {
  return <article className="box" style={{ padding: 13, top: "-8px", opacity: .5, zIndex: 4, "--brand": "#bad", backgroundColor: active ? "#cafe" : "var(--brand, #bad)" }}>
    Read <b>this</b> &amp; that
  </article>;
}
