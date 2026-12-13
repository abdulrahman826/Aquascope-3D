import { useEffect, useState } from "react";
import type { ComponentRef, OperatorIncident, Series } from "../domain/types";
import { clock, fmt } from "../ui/format";

const W = 1000;
const ROW = 30;

function path(s: Series, n: number, lo: number, hi: number): string {
  const span = hi - lo || 1;
  let d = "",
    pen = false;
  s.v.forEach((v, i) => {
    if (v === null) {
      pen = false; // gaps stay gaps: missing values are never drawn as 0
      return;
    }
    const x = (i / (n - 1)) * W,
      y = ROW - 3 - ((v - lo) / span) * (ROW - 6);
    d += `${pen ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
    pen = true;
  });
  return d;
}
const range = (ss: Series[]) => {
  const vs = ss.flatMap((s) => s.v.filter((v): v is number => v !== null));
  return [Math.min(...vs), Math.max(...vs)] as const;
};

type Props = {
  incident: OperatorIncident;
  timeIndex: number;
  setTimeIndex: (i: number) => void;
  selected: ComponentRef | null;
  onSelect: (r: ComponentRef) => void;
};

export function Timeline({ incident, timeIndex, setTimeIndex, selected, onSelect }: Props) {
  const n = incident.time_s.length;
  const [playing, setPlaying] = useState(false);
  // playback rate: samples per second (each sample is 30 min of simulated time); steps sample by sample, never
  // between samples
  const [rate, setRate] = useState(4);
  useEffect(() => {
    if (!playing) return;
    const h = setInterval(() => {
      if (timeIndex >= n - 1) setPlaying(false);
      else setTimeIndex(timeIndex + 1);
    }, 1000 / rate);
    return () => clearInterval(h);
  }, [playing, timeIndex, n, setTimeIndex, rate]);

  const det = incident.diagnosis.detector;
  const refEnd = det.referencePeriod_s[1];
  const cursorX = (timeIndex / (n - 1)) * W;
  const rows: { ref: ComponentRef; label: string; obs: Series; nom: Series | undefined; unit: string }[] = [
    ...[...incident.observed.pressure].map(([ref, obs]) => ({
      ref,
      label: `P ${ref.slice(5)}`,
      obs,
      nom: incident.nominal.pressure.get(ref),
      unit: "m",
    })),
    ...[...incident.observed.flow].map(([ref, obs]) => ({
      ref,
      label: `Q ${ref.slice(5)}`,
      obs,
      nom: incident.nominal.flow.get(ref),
      unit: "L/s",
    })),
  ];
  const score = det.score.v[timeIndex];
  const [slo, shi] = range([det.score]);

  return (
    <section className="panel timeline" aria-label="Telemetry timeline">
      <div className="tl-controls">
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setTimeIndex(0);
          }}
          aria-label="Rewind to the first sample"
          title="Rewind to the first sample"
        >
          ⏮
        </button>
        <button
          type="button"
          onClick={() => {
            // at the last sample, Replay restarts from the first instead of stopping on its first tick
            if (!playing && timeIndex >= n - 1) setTimeIndex(0);
            setPlaying(!playing);
          }}
          aria-pressed={playing}
        >
          {playing ? "Pause" : timeIndex >= n - 1 ? "Replay" : "Play"}
        </button>
        <button
          type="button"
          onClick={() => setTimeIndex(Math.max(0, timeIndex - 1))}
          aria-label="Previous sample"
        >
          ◀
        </button>
        <button
          type="button"
          onClick={() => setTimeIndex(Math.min(n - 1, timeIndex + 1))}
          aria-label="Next sample"
        >
          ▶
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setTimeIndex(n - 1);
          }}
          aria-label="Go to the last sample"
          title="Go to the last sample"
        >
          ⏭
        </button>
        <select
          aria-label="Playback speed"
          title="Playback speed (simulated time per real second)"
          value={rate}
          onChange={(e) => setRate(Number(e.target.value))}
        >
          <option value={2}>1 h/s</option>
          <option value={4}>2 h/s</option>
          <option value={8}>4 h/s</option>
          <option value={16}>8 h/s</option>
        </select>
        <input
          type="range"
          min={0}
          max={n - 1}
          value={timeIndex}
          onChange={(e) => setTimeIndex(Number(e.target.value))}
          aria-label="Time sample"
        />
        <span className="tl-time" data-testid="time-readout">
          {clock(incident.time_s[timeIndex]!)} of {clock(incident.time_s[n - 1]!)} · sample {timeIndex + 1}/
          {n} · 30-min samples, no interpolation
        </span>
        <span className="tl-legend">
          <i className="sw observed" /> observed <i className="sw model dashed" /> Core nominal model
        </span>
      </div>
      <div className="tl-rows">
        {rows.map((r) => {
          const [lo, hi] = range(r.nom ? [r.obs, r.nom] : [r.obs]);
          return (
            <button
              type="button"
              key={r.ref}
              className={`tl-row ${selected === r.ref ? "sel" : ""}`}
              onClick={() => onSelect(r.ref)}
              aria-label={`Select sensor ${r.label}`}
            >
              <span className="tl-label">
                {r.label}
                <small>{fmt(r.obs.v[timeIndex], r.unit, 1)}</small>
              </span>
              <svg viewBox={`0 0 ${W} ${ROW}`} preserveAspectRatio="none" data-visibility="observed">
                <rect
                  x={0}
                  y={0}
                  width={(refEnd / incident.time_s[n - 1]!) * W}
                  height={ROW}
                  className="refband"
                />
                {r.nom && <path d={path(r.nom, n, lo, hi)} className="ln model" />}
                <path d={path(r.obs, n, lo, hi)} className="ln observed" />
                <line
                  x1={0}
                  x2={0}
                  y1={0}
                  y2={ROW}
                  className="cursor"
                  style={{ transform: `translateX(${cursorX}px)` }}
                />
              </svg>
            </button>
          );
        })}
        <div className="tl-row det" data-visibility="model_output">
          <span className="tl-label">
            Detector
            <small>
              {score === undefined
                ? "unscored sample"
                : score === null
                  ? "not provided"
                  : `${score.toFixed(2)} σ`}
            </small>
          </span>
          <svg viewBox={`0 0 ${W} ${ROW}`} preserveAspectRatio="none">
            <rect
              x={0}
              y={0}
              width={(refEnd / incident.time_s[n - 1]!) * W}
              height={ROW}
              className="refband"
            />
            <line
              x1={0}
              x2={W}
              y1={ROW - 3 - ((det.threshold - slo) / (shi - slo || 1)) * (ROW - 6)}
              y2={ROW - 3 - ((det.threshold - slo) / (shi - slo || 1)) * (ROW - 6)}
              className="threshold"
            />
            <path d={path(det.score, n, slo, shi)} className="ln model solid" />
            {det.firstAlarm_s !== null && (
              <line
                x1={(incident.time_s.indexOf(det.firstAlarm_s) / (n - 1)) * W}
                x2={(incident.time_s.indexOf(det.firstAlarm_s) / (n - 1)) * W}
                y1={0}
                y2={ROW}
                className="alarm"
              />
            )}
            <line
              x1={0}
              x2={0}
              y1={0}
              y2={ROW}
              className="cursor"
              style={{ transform: `translateX(${cursorX}px)` }}
            />
          </svg>
        </div>
        <p className="foot">
          Shaded: day 1 reference period (not monitored, never alarms). Detector: {det.score.v.length} scores
          for {n} samples — the final sample at {clock(det.unscoredFinalSample_s ?? 0)} has no score.
          Threshold {det.threshold} σ
          {det.firstAlarm_s !== null ? `; first alarm ${clock(det.firstAlarm_s)}` : "; no alarm"}.
        </p>
      </div>
    </section>
  );
}
