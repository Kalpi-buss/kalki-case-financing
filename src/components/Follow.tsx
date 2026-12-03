import { Icon } from "./Icon";
import { Addr, Chip, Ext, Kv, Note, TxLink } from "./ui";
import { roleOf, type CaseView } from "../lib/caseData";
import { explorer } from "../lib/config";
import { loadEvents, trails, type Ev } from "../lib/events";
import { amount, ledger } from "../lib/format";
import { useLoad } from "../lib/useLoad";

function at(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short" });
}

function logLine(v: CaseView, e: Ev): string | null {
  const d = e.data;
  const who = (a: unknown) => roleOf(v.terms, String(a), v.cfg).name;
  const n = (x: unknown) => amount(BigInt(x as bigint));
  switch (e.name) {
    case "deposited": return `Deposit ${n(d.amount)} · ${who(d.backer)}`;
    case "refunded": return `Deposit taken back ${n(d.amount)} · ${who(d.backer)}`;
    case "escrow_funded": return `Money moved into the step escrow: ${n(d.amount)} · by ${who(d.signer)}`;
    case "refund_credited": return `Returned step ${Number(d.step) + 1} credited: ${n(d.amount)} · by ${who(d.signer)}`;
    case "sweep_credited": return `Escrow's remaining money credited: ${n(d.amount)}`;
    case "result_approved": return `Result ${d.outcome} approved by ${who(d.signer)}${Number(d.final_at) ? " · 24-hour wait starts" : ""}`;
    case "result_cancelled": return `Result cancelled by ${who(d.signer)}`;
    case "recovery_paid_in": return `Recovery paid in by the law firm: ${n(d.amount)}`;
    case "claimed": return `Claimed ${n(d.amount)} · ${who(d.backer)}`;
    case "pause_set": return Number(d.until) ? `New deposits paused by ${who(d.by)}` : `Pause lifted by ${who(d.by)}`;
    case "tw_init": return "Step escrow set up";
    case "tw_fund": return null; // shown by escrow_funded
    case "tw_ms_approve": return `Step ${((d.milestone_indices as number[]) ?? []).map((i) => Number(i) + 1).join(", ")} approved by ${who(d.approver)}`;
    case "tw_release": return `Step ${((d.payouts as { index: number }[]) ?? []).map((p) => Number(p.index) + 1).join(", ")} released by ${who(d.release_signer)}`;
    case "tw_ms_dispute": return `Step ${((d.milestone_indices as number[]) ?? []).map((i) => Number(i) + 1).join(", ")} disputed by ${who(d.signer)}`;
    case "tw_disp_resolve": return `Step ${((d.milestone_indices as number[]) ?? []).map((i) => Number(i) + 1).join(", ")} returned by the resolver multisig`;
    default: return null;
  }
}

function download(name: string, raw: unknown) {
  const blob = new Blob([JSON.stringify(raw, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function Follow({ v }: { v: CaseView }) {
  const ev = useLoad(() => loadEvents(v.cfg), [v.cfg.id, v.ledger]);
  const ms = v.escrow?.milestones ?? [];
  const tr = ev.data ? trails(ev.data.events, ms.length) : [];
  const t = v.terms;
  const who = (a: string) => roleOf(t, a, v.cfg);
  const open = ms.filter((m) => !m.released && !m.dispute.resolved).reduce((a, m) => a + m.amount, 0n);
  const releasedNet = tr.reduce((a, s) => a + (s.release?.net ?? 0n), 0n);
  const releasedFee = tr.reduce((a, s) => a + (s.release?.fee ?? 0n), 0n);
  const releasedGross = releasedNet + releasedFee;
  const fees = tr.reduce((a, s) => a + (s.release?.fee ?? 0n) + (s.returned?.fee ?? 0n), 0n);
  const src = ev.data?.source;

  return (
    <>
      {src?.kind === "rpc" && (
        <Note k="wait" icon="clock" title="Events read live from Stellar testnet RPC" id="events-source">
          <p>
            {src.reason} Testnet RPC keeps events for about 7 days; the event export script keeps them for good. Latest ledger {ledger(src.latest)}.
          </p>
        </Note>
      )}
      {src?.kind === "file" && (
        <Note k="wait" icon="doc" title={`Showing exported events up to ledger ${ledger(src.lastLedger)}`} id="events-source">
          <p>Exported {at(src.exportedAt)} by the event export script. Newer events appear after the next export. Balances below are read live.</p>
        </Note>
      )}
      {ev.error && (
        <Note k="err" icon="alert" title="Cannot read this case's events">
          <p>{ev.error}</p>
        </Note>
      )}

      {!v.state.funded ? (
        <Note k="wait" icon="clock" title={v.stage === "awaiting-funding" ? "Target reached. Waiting for a signer to move the money into the step escrow" : "Nothing has moved into the step escrow"}>
          <p>Steps start after the target is reached and a signer moves the money. Until then all deposits stay in the case funding contract.</p>
        </Note>
      ) : (
        <div className="cols2" style={{ marginBottom: 16 }}>
          <div className="card soft" style={{ margin: 0 }}>
            <Kv k="In the step escrow, not yet released" v={amount(open)} id="in-escrow" />
            <Kv
              k="Released steps, spent on legal costs"
              v={!ev.data ? "Reading…" : releasedGross ? `${amount(releasedGross)} (${amount(releasedNet)} to the law firm, ${amount(releasedFee)} fees)` : amount(0n)}
              id="released"
            />
            <Kv k="Trustless Work fees on every step, released or returned (0.3%)" v={ev.data ? amount(fees) : "Reading…"} />
          </div>
          <div className="card soft" style={{ margin: 0 }}>
            <Kv k="Held by the case contract" v={v.solvency ? amount(v.solvency.held) : "–"} />
            <Kv k="Owed to backers now" v={v.solvency ? amount(v.solvency.owed) : "–"} />
            <Kv
              k="Solvency"
              v={v.solvency ? (v.solvency.solvent ? <Chip k="ok">Holds what it owes</Chip> : <Chip k="risk">Holds less than it owes</Chip>) : "–"}
              id="solvency"
            />
            <p className="small" style={{ margin: "6px 0 0" }}>Read from the contract at ledger {ledger(v.ledger)}. Anyone can make the same call.</p>
          </div>
        </div>
      )}

      {ms.length > 0 && (
        <section aria-label="Steps" data-testid="follow-steps">
          <div className="fhead" aria-hidden="true"><span>Step</span><span>Court entry</span><span>Approvals</span><span>Release</span><span>Explorer</span></div>
          {ms.map((m, i) => {
            const s = tr[i];
            const approvers = s?.approvals.length ? s.approvals : m.approvals.approved_by.map((by) => ({ by, tx: "", at: "", ledger: 0 }));
            return (
              <div className="chain" key={i} data-testid={`step-${i + 1}`}>
                <div className="hd"><span>{i + 1}. {v.cfg.steps[i] ?? m.description}</span><span className="num" style={{ fontWeight: 600, fontSize: 14 }}>{amount(m.amount)}</span></div>
                <div>
                  <span className="lab">Court entry</span>
                  {m.evidence ? <span className="mono">{m.evidence}</span> : <><Chip k="wait">Practice</Chip><br /><span className="small">No court entry: practice step. In the replay: entry, date, record link and hash.</span></>}
                </div>
                <div>
                  <span className="lab">Approvals</span>
                  {approvers.length ? (
                    <>
                      <Chip k={approvers.length >= m.approvals.target ? "ok" : "wait"}>{approvers.length} of 3</Chip>
                      {approvers.map((a) => (
                        <div key={a.by + a.tx} className="small">
                          {who(a.by).name} {a.tx || a.ledger ? <>· <TxLink hash={a.tx} ledger={a.ledger} /></> : null}
                        </div>
                      ))}
                    </>
                  ) : (
                    <span className="small">None yet</span>
                  )}
                </div>
                <div>
                  <span className="lab">Release</span>
                  {s?.release ? (
                    <>
                      <Chip k="out" label={`Released by ${who(s.release.by).name}`}>Outside</Chip>
                      <div className="small">Released by {who(s.release.by).name} · {amount(s.release.net)} to the law firm · <TxLink hash={s.release.tx} ledger={s.release.ledger} /></div>
                    </>
                  ) : s?.returned || m.dispute.resolved ? (
                    <>
                      <Chip k="ret">Returned</Chip>
                      <div className="small">
                        {s?.dispute && <>Disputed by {who(s.dispute.by).name}{s.dispute.reason ? ` (“${s.dispute.reason}”)` : ""} · <TxLink hash={s.dispute.tx} ledger={s.dispute.ledger} /><br /></>}
                        {s?.returned && <>Returned by the resolver multisig, {amount(s.returned.amount)} to the case contract · <TxLink hash={s.returned.tx} ledger={s.returned.ledger} /><br /></>}
                        {s?.credited ? <>Credited to backers {amount(s.credited.amount)} · <TxLink hash={s.credited.tx} ledger={s.credited.ledger} /></> : "Waiting for a signer to record it, then it is added to what backers claim."}
                      </div>
                    </>
                  ) : m.dispute.is_disputed ? (
                    <><Chip k="risk">Frozen</Chip><div className="small">Frozen by a dispute: can now only be returned, never released.</div></>
                  ) : m.approvals.approval_count >= m.approvals.target ? (
                    <><Chip k="out">Waiting</Chip><div className="small">Approved. Waiting for an outside person to release.</div></>
                  ) : (
                    <span className="small">Not released</span>
                  )}
                </div>
                <div>
                  <span className="lab">Explorer</span>
                  <Ext href={explorer.contract(v.cfg.escrow)}>Escrow</Ext>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <div className="cols2" style={{ marginTop: 20 }}>
        <div className="card">
          <h2>Case log</h2>
          {!ev.data && !ev.error && <p className="small">Reading events…</p>}
          <ul className="log" data-testid="case-log">
            {ev.data?.events
              .slice()
              .reverse()
              .map((e) => {
                const line = logLine(v, e);
                if (!line) return null;
                return (
                  <li key={e.id}>
                    <span>{line}</span>
                    <TxLink hash={e.tx} ledger={e.ledger} />
                  </li>
                );
              })}
          </ul>
          {ev.data && (
            <button className="btn sec" onClick={() => download(`${v.cfg.id}-events.json`, ev.data!.raw)}>
              <Icon n="doc" />
              Download all events (JSON)
            </button>
          )}
          {v.cfg.record_url && (
            <p className="help">Every transaction and refusal of this listing is recorded in the repository: <Ext href={v.cfg.record_url}>practice records</Ext>.</p>
          )}
        </div>
        <div className="card">
          <h2>Who signs</h2>
          <div className="people">
            {[t.outside, t.backup, ...t.team].map((a) => {
              const r = who(a);
              return (
                <div key={a}>
                  <span>
                    <b>{r.name}</b>
                    <br />
                    <span className="small">
                      {r.kind === "outside" ? (a === t.outside ? "Approves and releases" : "Releases") : "Approves, never releases"} · <Ext tall href={explorer.account(a)}><Addr a={a} /></Ext>
                    </span>
                  </span>
                  {r.kind === "outside" ? <Chip k="out">Outside</Chip> : <Chip k="team">Team</Chip>}
                </div>
              );
            })}
          </div>
          <p className="small" style={{ marginTop: 10 }}>
            The real outside signer and backup are on hold. In practice both outside keys are held by the team, so these releases show the route, not an
            outside check.
          </p>
          {t.resolver && <Kv k="Resolver multisig" v={<Ext href={explorer.account(t.resolver)}><Addr a={t.resolver} /></Ext>} />}
          <Kv k="Admin multisig" v={<Ext href={explorer.account(t.admin)}><Addr a={t.admin} /></Ext>} />
        </div>
      </div>
    </>
  );
}
