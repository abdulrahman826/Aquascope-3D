import { useEffect, useState } from "react";
import { BUILD, shortCommit } from "./buildInfo";
import { EMBEDDED_REGISTRY } from "./contract/embeddedRegistry";
import { loadOperatorPackage } from "./contract/loadOperator";
import type { Result, VerifiedOperator } from "./contract/verify";
import { Workstation } from "./ui/Workstation";

export function App() {
  const [res, setRes] = useState<Result<VerifiedOperator> | null>(null);
  useEffect(() => {
    void loadOperatorPackage([...EMBEDDED_REGISTRY.keys()][0]!, EMBEDDED_REGISTRY).then(setRes);
  }, []);
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">AquaScope 3D</span>
        {res && (
          <span className={`badge ${res.ok ? "ok" : "fail"}`}>
            {res.ok ? "package verified" : "package rejected"}
          </span>
        )}
        <span className={BUILD.dirty ? "build dirty" : "build"}>
          build {shortCommit(BUILD.commit)}
          {BUILD.dirty ? " · DIRTY BUILD" : ""}
        </span>
      </header>
      {res?.ok && <Workstation incident={res.value.incident} markers={[]} revealed={null} side={null} />}
      {res && !res.ok && <pre>{res.error}</pre>}
    </div>
  );
}
