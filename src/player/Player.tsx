import { useEffect, useMemo, useRef, useState } from "react";
import { BUILD } from "../buildInfo";
import type { Check, VerifiedOperator } from "../contract/verify";
import type { ChoiceId, ComponentRef } from "../domain/types";
import { loadReveal } from "../reveal/revealLoader";
import type { Marker } from "../scene/NetworkScene";
import { Checks, download } from "../ui/Checks";
import { Workstation } from "../ui/Workstation";
import { issueLockToken, type LockToken } from "./lockToken";
import { initial, next, POST_LOCK, type Event, type Stage, type State } from "./machine";
import { buildReceipt, LOCK_STATEMENT, SEPARATION_STATEMENT, type BuiltReceipt } from "./receipt";
import { RevealPanel } from "./RevealPanel";
import {
  archive,
  loadSession,
  lock,
  newRecord,
  resetPhrase,
  resetSession,
  saveSession,
  withEvent,
  type SessionRecord,
} from "./session";
import { CHOICE_TEXT, StagePanel, Stepper, ivText } from "./StagePanel";

type Props = { verified: VerifiedOperator; operatorChecks: Check[]; storage?: Storage };

/** Boot from storage: valid record → restore; invalid → recovery; none → facilitator start. */
function boot(storage: Storage, v: VerifiedOperator): { st: State; record: SessionRecord | null } {
  const l = loadSession(storage, v.packageId, v.operatorRoot);
  if (l.kind === "none") return { st: initial, record: null };
  if (l.kind === "invalid")
    return { st: next(initial, { t: "RECOVER", raw: l.raw, problem: l.problem }), record: null };
  const record = withEvent(l.record, "restored");
  const e: Event =
    l.record.choice === null ? { t: "RESTORE_OPEN" } : { t: "RESTORE_LOCKED", choice: l.record.choice };
  return { st: next(initial, e), record };
}

function ResetForm({ packageId, label, onReset }: { packageId: string; label: string; onReset: () => void }) {
  const [text, setText] = useState("");
  const phrase = resetPhrase(packageId);
  return (
    <form
      className="reset-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text === phrase) onReset();
      }}
    >
      <label>
        <span>
          Type <code>{phrase}</code> to confirm (a deliberate-action guard, not authentication):
        </span>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Confirmation phrase"
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <button type="submit" className="danger" disabled={text !== phrase}>
        {label}
      </button>
    </form>
  );
}

export function Player({ verified, operatorChecks, storage = window.localStorage }: Props) {
  const inc = verified.incident;
  const [booted] = useState(() => boot(storage, verified));
  const [st, setSt] = useState<State>(booted.st);
  const [record, setRecord] = useState<SessionRecord | null>(booted.record);
  const [confirming, setConfirming] = useState(false);
  const [receipt, setReceipt] = useState<BuiltReceipt | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const token = useRef<LockToken | null>(
    booted.record?.choice ? issueLockToken(verified.packageId, booted.record.choice) : null,
  );
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (record) saveSession(storage, record);
  }, [record, storage]);

  const go = (e: Event) => setSt((s) => next(s, e));
  const startNew = () => {
    resetSession(storage); // archives any previous record (valid or not) before clearing
    setRecord(newRecord(verified.packageId, verified.operatorRoot));
    setReceipt(null);
    setConfirming(false);
    token.current = null;
    setSt((s) => next(next(s, { t: "FACILITATOR_RESET" }), { t: "START" }));
  };
  const doLock = () => {
    if (st.s !== "OPERATOR" || st.choice === null || record === null) return;
    const r = lock(record, st.choice);
    saveSession(storage, r); // persist before the UI shows the locked state
    token.current = issueLockToken(verified.packageId, st.choice);
    setRecord(r);
    setConfirming(false);
    go({ t: "LOCK" });
  };
  const onFiles = async (files: File[]) => {
    // an empty selection is a cancelled dialog, not a failed reveal: no state change, nothing recorded
    if (!token.current || record === null || files.length === 0) return;
    go({ t: "REVEAL_BEGIN" });
    const res = await loadReveal(token.current, verified, files);
    if (fileInput.current) fileInput.current.value = "";
    if (res.ok) {
      setRecord(withEvent(record, "reveal_verified", files.map((f) => f.name).join(", ")));
      go({ t: "REVEAL_OK", checks: res.checks, revealed: res.value });
    } else {
      setRecord(withEvent(record, "reveal_failed", res.error));
      go({ t: "REVEAL_FAIL", checks: res.checks, error: res.error });
    }
  };
  const createReceipt = async () => {
    if (st.s !== "REVEALED" || record === null) return;
    try {
      const r = withEvent(record, "receipt_created");
      const b = await buildReceipt({
        incident: inc,
        revealed: st.revealed,
        record: r,
        operatorChecks,
        revealChecks: st.checks,
        app: BUILD,
      });
      archive(storage, { kind: "receipt", sessionId: r.sessionId, text: b.json });
      setRecord(r);
      setReceipt(b);
      setReceiptError(null);
    } catch (e) {
      setReceiptError(String(e));
    }
  };
  const receiptName = record
    ? `trust-receipt-${verified.packageId}-${record.sessionId.slice(0, 8)}.json`
    : "trust-receipt.json";

  const markers = useMemo((): Marker[] => {
    if (st.s === "OPERATOR") {
      const d = inc.diagnosis;
      switch (st.stage) {
        case "diagnosis": {
          const at = new Map<ComponentRef, string[]>(); // one marker per component, listing every hypothesis there
          d.hypotheses.forEach((h, i) =>
            h.locations.forEach((ref) => at.set(ref, [...(at.get(ref) ?? []), `H${i + 1}`])),
          );
          return [...at].map(([ref, hs]) => ({ ref, kind: "model" as const, label: hs.join(" ") }));
        }
        case "investigation":
          return inc.investigation.recommended
            ? [{ ref: inc.investigation.recommended, kind: "model", label: "recommended gauge" }]
            : [];
        case "measurement":
          return [
            {
              ref: inc.measurement.node,
              kind: "measure",
              label: `simulated ${inc.measurement.reading_m.toFixed(2)} m`,
            },
          ];
        case "confirmation":
          return inc.confirmation.location
            ? [{ ref: inc.confirmation.location, kind: "model", label: "confirmed (simulated)" }]
            : [];
        case "decision": {
          const t = st.choice ? inc.choices[st.choice].intervention.target : null;
          return t
            ? [
                {
                  ref: t,
                  kind: "model",
                  label: `${CHOICE_TEXT[st.choice!].title}: ${ivText(inc.choices[st.choice!].intervention)}`,
                },
              ]
            : [];
        }
      }
    }
    if (st.s === "REVEALED" && st.revealed.truth.location)
      return [
        {
          ref: st.revealed.truth.location,
          kind: "truth",
          label: `true fault: ${st.revealed.truth.eventClass}`,
        },
      ];
    return [];
  }, [st, inc]);

  const topState =
    st.s === "OPERATOR" ? (
      <Stepper stage={st.stage} onStage={(stage: Stage) => go({ t: "STAGE", stage })} />
    ) : POST_LOCK.includes(st.s) && "choice" in st ? (
      <span className="badge locked" data-testid="lock-badge">
        DECISION LOCKED: {CHOICE_TEXT[st.choice].title}
      </span>
    ) : null;

  if (st.s === "FACILITATOR_START" || st.s === "RECOVERY")
    return (
      <main className="screen" aria-label={st.s === "RECOVERY" ? "Session recovery" : "Facilitator start"}>
        <section className="panel">
          {st.s === "RECOVERY" ? (
            <>
              <h1>Session record cannot be used</h1>
              <p>
                The saved session record <b>{st.problem}</b>. It is not restored. The facilitator can download
                it for the record, then start a new session (the record is archived first).
              </p>
              <button
                type="button"
                onClick={() => download(`invalid-session-record-${verified.packageId}.json`, st.raw)}
              >
                Download raw record
              </button>
            </>
          ) : (
            <>
              <h1>Facilitator: start a session</h1>
              <p>
                Package <b>{inc.displayLabel}</b> (<code>{verified.packageId}</code>) passed operator
                verification. The operator will work through the incident and lock a decision. Only then can
                the facilitator supply the reveal files.
              </p>
            </>
          )}
          <Checks checks={operatorChecks} title="Operator package verification (L0–L4)" />
          <p className="statement">{SEPARATION_STATEMENT}</p>
          <p className="statement">{LOCK_STATEMENT}</p>
          <ResetForm packageId={verified.packageId} label="Start new session" onReset={startNew} />
        </section>
      </main>
    );

  const side =
    st.s === "OPERATOR" ? (
      <StagePanel
        incident={inc}
        stage={st.stage}
        onStage={(stage) => go({ t: "STAGE", stage })}
        choice={st.choice}
        onChoose={(c: ChoiceId) => go({ t: "CHOOSE", choice: c })}
        onLock={doLock}
        confirming={confirming}
        setConfirming={setConfirming}
      />
    ) : st.s === "REVEALED" ? (
      <RevealPanel
        incident={inc}
        revealed={st.revealed}
        choice={st.choice}
        revealChecks={st.checks}
        receipt={receipt}
        receiptError={receiptError}
        onCreateReceipt={() => void createReceipt()}
        onDownloadReceipt={() => receipt && download(receiptName, receipt.json)}
      />
    ) : (
      <section className="panel" aria-label="Decision locked">
        <h2>Decision locked</h2>
        <p>
          Locked: <b>{CHOICE_TEXT[st.choice].title}</b> — simulated intervention{" "}
          {ivText(inc.choices[st.choice].intervention)}
          {record?.lockedAt ? ` at ${record.lockedAt}` : ""}.
        </p>
        <p className="statement">{LOCK_STATEMENT}</p>
        <h4>Facilitator: supply the reveal files</h4>
        <p className="muted">
          Select all reveal files for <code>{verified.packageId}</code> (manifest.core.json, link.json and the
          section files). They are checked against the commitment{" "}
          <code className="num">{verified.revealCommitment.slice(0, 16)}…</code> fixed before the decision.
          They are not stored; after a reload they must be supplied again.
        </p>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".json"
          aria-label="Reveal files"
          disabled={st.s === "REVEALING"}
          onChange={(e) => void onFiles([...(e.target.files ?? [])])}
        />
        {st.s === "REVEALING" && <p className="muted">Verifying…</p>}
        {st.s === "REVEAL_FAILED" && (
          <div className="block warn" role="alert" data-testid="reveal-failed">
            <b>Reveal rejected.</b> {st.error} The decision stays locked; select the correct files to retry.
            <Checks checks={st.checks} title="Reveal verification (L5)" />
          </div>
        )}
        <p className="statement">{SEPARATION_STATEMENT}</p>
      </section>
    );

  return (
    <>
      <div className="statebar">{topState}</div>
      <Workstation
        incident={inc}
        markers={markers}
        revealed={st.s === "REVEALED" ? st.revealed : null}
        side={
          <>
            {side}
            {POST_LOCK.includes(st.s) && (
              <details className="panel facilitator">
                <summary>Facilitator: end this session and start a new one</summary>
                <ResetForm
                  packageId={verified.packageId}
                  label="Reset and start new session"
                  onReset={startNew}
                />
              </details>
            )}
          </>
        }
        sceneBanner={st.s === "REVEALED" ? <div className="scene-banner">SIMULATOR VIEW</div> : undefined}
      />
    </>
  );
}
