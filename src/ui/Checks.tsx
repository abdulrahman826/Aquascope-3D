import type { Check } from "../contract/verify";

export function Checks({ checks, title }: { checks: Check[]; title: string }) {
  const failed = checks.filter((c) => c.status === "fail").length;
  return (
    <details className="checks-box" open={failed > 0}>
      <summary>
        {title}: {checks.filter((c) => c.status === "pass").length} pass, {failed} fail,{" "}
        {checks.filter((c) => c.status === "not_run").length} not run
      </summary>
      <ul className="checks">
        {checks.map((c) => (
          <li key={c.id} data-check={c.id} data-status={c.status}>
            <span className={`st-${c.status}`}>{c.status === "not_run" ? "not run" : c.status}</span>
            <span className="muted">{c.level}</span>
            <span>{c.label}</span>
            {c.detail && <span className="detail">{c.detail}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
