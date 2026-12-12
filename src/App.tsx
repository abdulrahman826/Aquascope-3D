import { BUILD, shortCommit } from "./buildInfo";

export function App() {
  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">AquaScope 3D</span>
        <span className={BUILD.dirty ? "build dirty" : "build"}>
          build {shortCommit(BUILD.commit)}
          {BUILD.dirty ? " · DIRTY BUILD" : ""}
        </span>
      </header>
    </div>
  );
}
