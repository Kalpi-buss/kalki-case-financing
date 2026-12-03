import { useEffect, useState } from "react";
import { Link, NavLink, useParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Addr, Chip, Dot, Ext, Kv, Note, TxLink } from "../components/ui";
import { Follow } from "../components/Follow";
import { caseFunding, type Sent } from "../contracts/case_funding";
import { loadCase, roleOf, STAGE_WORDS, type CaseView } from "../lib/caseData";
import { explorer, loadCases } from "../lib/config";
import { plainError } from "../lib/errors";
import { amount, ledger, parseAmount, relative, when } from "../lib/format";
import { trustline } from "../lib/rpc";
import { useLoad } from "../lib/useLoad";
import { useWallet } from "../lib/wallet";
import { STAGE_CHIP } from "./Cases";

export function CasePage({ tab }: { tab: "deposit" | "follow" }) {
  const { id } = useParams();
  const w = useWallet();
  const cases = useLoad(loadCases, []);
  const cfg = cases.data?.find((c) => c.id === id);
  const address = w.phase === "connected" ? w.address : undefined;
  const view = useLoad(() => (cfg ? loadCase(cfg, address) : Promise.resolve(undefined)), [cfg?.id, address]);
  const v = view.data && view.data.cfg.id === id ? view.data : undefined;

  if (cases.data && !cfg) return <p>No listing with this name. <Link to="/cases">See the cases</Link>.</p>;
  return (
    <>
      <div className="crumb"><Link to="/cases">Cases</Link> › Practice</div>
      <h1>{cfg?.title ?? "Reading…"}</h1>
      <p className="sub">
        {cfg?.summary} {v && <Chip k={STAGE_CHIP[v.stage]}>{STAGE_WORDS[v.stage]}</Chip>}
      </p>
      <nav className="tabs" aria-label="Case">
        <NavLink to={`/cases/${id}`} end className={({ isActive }) => (isActive ? "on" : "")} data-testid="tab-deposit">Deposit and claim</NavLink>
        <NavLink to={`/cases/${id}/follow`} className={({ isActive }) => (isActive ? "on" : "")} data-testid="tab-follow">Follow</NavLink>
      </nav>
      {view.error && (
        <Note k="err" icon="alert" title="Cannot read the case contract">
          <p>{v ? `Showing the copy from ledger ${ledger(v.ledger)}. Deposits, refunds and claims are off until it can be read again.` : "Try again in a minute."}</p>
          <button className="btn sec" onClick={view.reload}>Read again</button>
        </Note>
      )}
      {!v && !view.error && <p className="small">Reading from the contract…</p>}
      {v && tab === "deposit" && <DepositAndClaim v={v} reload={view.reload} stale={!!view.error} />}
      {v && tab === "follow" && <Follow v={v} />}
    </>
  );
}

function People({ v }: { v: CaseView }) {
  const t = v.terms;
  const row = (a: string, what: string, chip: JSX.Element) => (
    <div key={a}>
      <span>
        <b>{roleOf(t, a, v.cfg).name}</b>
        <br />
        <span className="small">{what} · <Ext tall href={explorer.account(a)}><Addr a={a} /></Ext></span>
      </span>
      {chip}
    </div>
  );
  return (
    <div className="people">
      {row(t.outside, "Approves and releases. Real outside signer on hold.", <Chip k="out" label="Outside key, stand-in for practice">Outside</Chip>)}
      {row(t.backup, "Releases. Real backup on hold.", <Chip k="out" label="Outside key, stand-in for practice">Outside</Chip>)}
      {t.team.map((a) => row(a, "Approves, never releases", <Chip k="team">Team</Chip>))}
    </div>
  );
}

function Terms({ v }: { v: CaseView }) {
  const t = v.terms;
  return (
    <div className="card">
      <h2>Terms, fixed at listing</h2>
      <Kv k="Target" v={`${amount(t.target)} TUSDC`} />
      <Kv k="Deposits close" v={when(t.fund_deadline)} />
      <Kv k="End date" v={when(t.end_date)} />
      <Kv k="Backers' part of a recovery" v={`${amount(t.backers_part)} TUSDC`} />
      <Kv k="Who may deposit" v={`${t.backers.length} listed wallets`} />
      <Kv k="Cap" v={`${amount(t.cap)} TUSDC`} />
      <Kv k="Platform fee" v={String(t.fee_bps)} />
      <Kv k="Rules file" v="none: practice steps" />
      <p className="small" style={{ margin: "10px 0 0" }}>
        These terms are fixed. The contract has no upgrade function. Read from contract{" "}
        <Ext tall href={explorer.contract(v.cfg.case)}><Addr a={v.cfg.case} /></Ext> at ledger {ledger(v.ledger)}.
      </p>
    </div>
  );
}

function Risks() {
  return (
    <Note k="risk" icon="alert" title="Before you deposit" id="risks">
      <ul>
        <li>Test tokens have no value. Released steps are spent on legal costs and do not come back.</li>
        <li>The escrow software is a test version, not checked by an outside auditor.</li>
        <li>A returned step is meant to come back to the case contract. The code does not force this; the outside people promise it in writing.</li>
        <li>In practice, the outside people are team stand-in keys. Their real keys are on hold.</li>
        <li>The contract cannot be changed once deployed. The 10,000 cap limits what a mistake can touch.</li>
      </ul>
    </Note>
  );
}

function Endings({ v }: { v: CaseView }) {
  return (
    <div className="card">
      <h2>What can happen to this money</h2>
      <div className="ends">
        <div><b><Icon n="ok" />Target reached</b>The money moves into the step escrow. Each step is paid to the law firm only after 2 of 3 signers approve and an outside person releases it.</div>
        <div><b style={{ color: "var(--amb-ink)" }}><Icon n="ret" />Target missed by {when(v.terms.fund_deadline)}</b>You take back your full deposit. Nothing is spent.</div>
        <div><b style={{ color: "var(--amb-ink)" }}><Icon n="ret" />A step is missed</b>That step comes back to the case contract, less 0.3%, and is added to what you claim when the case ends.</div>
        <div><b><Icon n="doc" />Won or settled</b>The law firm pays in the backers' part of the recovery. You are repaid in proportion to your deposit. Nothing is promised.</div>
        <div><b><Icon n="doc" />Lost, or the end date passes</b>You claim your part of what is left. Steps already released were spent on legal costs.</div>
      </div>
    </div>
  );
}

function StepList({ v }: { v: CaseView }) {
  const ms = v.escrow?.milestones ?? [];
  return (
    <div className="card">
      <h2>Steps</h2>
      <ol className="steps">
        {ms.map((m, i) => {
          const k = m.released ? "ok" : m.dispute.resolved ? "ret" : m.approvals.approval_count >= m.approvals.target ? "out" : "wait";
          const word = m.released
            ? "Released by an outside person"
            : m.dispute.resolved
              ? "Returned to the case contract"
              : m.dispute.is_disputed
                ? "Frozen by a dispute: can only be returned"
                : m.approvals.approval_count >= m.approvals.target
                  ? "Approved. Waiting for an outside person to release"
                  : `${m.approvals.approval_count} of ${m.approvals.target} approvals`;
          return (
            <li key={i}>
              <Dot k={k} n={i + 1} />
              <div className="st">
                <b>{v.cfg.steps[i] ?? m.description} · <span className="num">{amount(m.amount)}</span></b>
                <span className="m">{v.state.funded ? word : "Starts once the target is reached and the money moves into the step escrow"}</span>
              </div>
            </li>
          );
        })}
        {!ms.length && <li><Dot k="wait" n={1} /><div className="st"><b>No step escrow for this listing</b><span className="m">Its target is never reached in this practice run, so nothing moves into an escrow.</span></div></li>}
      </ol>
      <p className="small" style={{ margin: "10px 0 0" }}>
        Practice steps have no court entry. In the replay each step names its court entry from the rules file. <Link className="tall" to={`/cases/${v.cfg.id}/follow`}>Follow every step</Link>
      </p>
    </div>
  );
}

function Outcome({ v }: { v: CaseView }) {
  if (v.stage === "result-wait" && v.pending) {
    return (
      <div className="card" data-testid="result-card">
        <h2>Result</h2>
        <p><b>{v.pending.outcome}</b>, approved and waiting</p>
        {v.pending.approvals.map((a) => {
          const r = roleOf(v.terms, a, v.cfg);
          return <Chip key={a} k={r.kind === "outside" ? "out" : "ok"}>{r.name}</Chip>;
        })}
        <Note k="wait" icon="clock" title={`Final at ${when(v.pending.final_at)} (${relative(v.pending.final_at, v.now)})`}>
          <p>Until then either outside person can cancel it. Claims open when it is final.</p>
        </Note>
      </div>
    );
  }
  if (v.stage === "claims") {
    return (
      <div className="card" data-testid="result-card">
        <h2>Result</h2>
        {v.result ? (
          <p><b>{v.result}</b>, final. <Chip k="ok">2 of 3, one outside</Chip></p>
        ) : (
          <Note k="ret" icon="ret" title="The end date passed with no result">
            <p>Claims are open for what is left: steps returned to the case contract and anything paid in. Released steps paid legal costs and do not come back.</p>
          </Note>
        )}
      </div>
    );
  }
  return null;
}

/** Trustless Work keeps 0.3% of each released step; the rest goes to the law firm. Same split the Follow page reads from the release events. */
function releaseFee(ms: { amount: bigint; released: boolean }[]): bigint {
  return ms.filter((m) => m.released).reduce((a, m) => a + (m.amount * 30n) / 10_000n, 0n);
}

function CameBack({ v }: { v: CaseView }) {
  if (!v.state.funded) return null;
  const released = (v.escrow?.milestones ?? []).filter((m) => m.released).reduce((a, m) => a + m.amount, 0n);
  const fee = releaseFee(v.escrow?.milestones ?? []);
  return (
    <div className="card">
      <h2>What came back to backers</h2>
      <Kv k="Returned steps, credited to the case contract" v={amount(v.state.credited)} id="credited" />
      <Kv k="Paid in by the law firm (backers' part)" v={amount(v.state.recovery)} />
      <Kv k="Claimed by backers so far" v={amount(v.state.claimed)} />
      <Kv k="Released steps, spent on legal costs" v={released ? `${amount(released)} (${amount(released - fee)} to the law firm, ${amount(fee)} fees)` : amount(0n)} id="released" />
    </div>
  );
}

type Act = { kind: "deposit" | "refund" | "claim"; stage: "" | "check" | "wallet" | "network" | "done"; sent?: Sent; error?: string; amount?: bigint };

function DepositAndClaim({ v, reload, stale }: { v: CaseView; reload: () => void; stale: boolean }) {
  const me = v.me;
  const [act, setAct] = useState<Act | null>(null);
  const [typed, setTyped] = useState("");
  const [sheet, setSheet] = useState(false);
  const tok = useLoad(() => (me ? trustline(me.address, v.cfg.asset.code, v.cfg.asset.issuer) : Promise.resolve(null)), [me?.address, v.cfg.id, act?.stage === "done"]);
  const room = v.terms.target - v.state.total;
  const amt = parseAmount(typed);
  const over = amt !== null && amt > room;
  const tooMuch = amt !== null && tok.data && amt > tok.data.balance;
  const canDeposit = v.stage === "deposits" && !v.paused && !stale && me?.listed && tok.data?.exists;

  useEffect(() => {
    if (!sheet) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [sheet]);

  const run = async (kind: Act["kind"], value?: bigint) => {
    if (!me) return;
    setAct({ kind, stage: "check", amount: value });
    try {
      const on = (s: "wallet" | "network") => setAct((a) => (a ? { ...a, stage: s } : a));
      const sent =
        kind === "deposit"
          ? await caseFunding.deposit(v.cfg.case, me.address, value!, on)
          : kind === "refund"
            ? await caseFunding.refund(v.cfg.case, me.address, on)
            : await caseFunding.claim(v.cfg.case, me.address, on);
      setAct({ kind, stage: "done", sent, amount: value ?? sent.value });
      setSheet(false);
      setTyped("");
      reload();
    } catch (e) {
      setAct({ kind, stage: "", error: plainError(e), amount: value });
    }
  };

  const busy = act && act.stage !== "" && act.stage !== "done";
  const busyWords = act?.stage === "check" ? "Checking with the network…" : act?.stage === "wallet" ? "Sign in your wallet…" : "Sending to the network…";
  const refundable = me && me.backer.deposit > 0n && !me.backer.refunded;
  const doneWords = act?.kind === "deposit" ? "recorded under" : act?.kind === "refund" ? "sent back to" : "sent to";

  return (
    <>
        <div className="card">
        <div className="big num" data-testid="total">{amount(v.state.total)}<small>of {amount(v.terms.target)} TUSDC</small></div>
        <div className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Number((v.state.total * 100n) / (v.terms.target || 1n)))}%` }} /></div>
        <p className="small" style={{ margin: 0 }}>
          {v.stage === "deposits"
            ? `Deposits close ${when(v.terms.fund_deadline)} (${relative(Number(v.terms.fund_deadline), v.now)})`
            : v.stage === "refunds"
              ? v.state.total < v.terms.target
                ? `Deposits closed ${when(v.terms.fund_deadline)}, target missed`
                : "Target reached, but the case never started by its end date"
              : "Deposits closed at target"}{" "}
          · read at ledger {ledger(v.ledger)} ·{" "}
          <button className="linkbtn reread" onClick={reload} data-testid="reread">Read again</button>
        </p>
      </div>
    <div className="cols act-first">
      <div>
        {v.stage === "awaiting-funding" && (
          <Note k="wait" icon="clock" title="Target reached. Waiting for a signer to move the money into the step escrow">
            <p>Steps start after that. Until then all deposits are in the case funding contract.</p>
          </Note>
        )}
        {v.stage === "refunds" && (
          <Note k="ret" icon="ret" title={v.state.total < v.terms.target ? "The target was not reached" : "The case never started by its end date"} id="refund-note">
            <p>
              Deposits closed {when(v.terms.fund_deadline)} with {amount(v.state.total)} of {amount(v.terms.target)}. Every backer takes back their full
              deposit. Nothing was spent and no fee is taken.
            </p>
          </Note>
        )}
        {v.stage === "steps" && (
          <Note k="wait" icon="clock" title="Steps under way">
            <p>Claims open when a result is final, or on {when(v.terms.end_date)} ({relative(Number(v.terms.end_date), v.now)}).</p>
          </Note>
        )}
        <Outcome v={v} />
        <CameBack v={v} />
        <StepList v={v} />
        <div className="card">
          <h2>Who signs</h2>
          <People v={v} />
        </div>
      </div>

      <div>
        <div className="card soft" data-testid="your-part">
          <h2>Your part</h2>
          {!me && (
            <p className="small">
              <Link className="tall" to="/">Connect a wallet</Link> to see your part. You can follow every step without one.
            </p>
          )}
          {me && (
            <>
              <Kv k="Your wallet" v={<><Addr a={me.address} /> · {me.listed ? "listed" : "not listed"}</>} id="listed" />
              <Kv k="Deposited" v={amount(me.backer.deposit)} id="my-deposit" />
              {me.backer.refunded && <Kv k="Taken back" v={amount(me.backer.deposit)} id="my-refund" />}
              {v.state.funded && <Kv k="Claimed so far" v={amount(me.backer.claimed)} id="my-claimed" />}
              {v.state.total > 0n && me.backer.deposit > 0n && <Kv k="Your part of all deposits" v={`${((Number(me.backer.deposit) / Number(v.state.total)) * 100).toFixed(0)}%`} />}
              {v.stage === "deposits" && <Kv k="Room before the target" v={amount(room)} />}
              {tok.data && <Kv k={`${v.cfg.asset.code} in your wallet`} v={tok.data.exists ? amount(tok.data.balance) : "not added"} id="wallet-token" />}
              {v.state.funded && (
                <div style={{ paddingTop: 10 }}>
                  <span className="small">You can claim{v.stage === "claims" ? " now" : " when claims open"}</span>
                  <div className="big num" data-testid="claimable">{amount(me.claimable)}<small>TUSDC</small></div>
                </div>
              )}
            </>
          )}
        </div>

        {act?.stage === "done" && act.sent && (
          <Note k="ok" icon="ok" title={`${amount(act.amount ?? 0n)} TUSDC ${doneWords} ${me ? me.address.slice(0, 4) + "…" + me.address.slice(-4) : "your wallet"}`} id="action-done">
            <p>
              Accepted by the network{act.sent.ledger ? ` at ledger ${ledger(act.sent.ledger)}` : ""}. <TxLink hash={act.sent.hash} label="View transaction" />
            </p>
          </Note>
        )}
        {act?.error && (
          <Note k="err" icon="alert" title="Not sent" id="action-error">
            <p>{act.error}</p>
          </Note>
        )}

        {v.stage === "deposits" && (
          <>
            {v.paused && (
              <Note k="err" icon="clock" title={v.pausedUntil ? `New deposits are paused until ${when(v.pausedUntil)}` : "New deposits are paused"}>
                <p>Set by the admin multisig, which needs an outside key. A pause lasts at most 14 days. Refunds and claims still work.</p>
              </Note>
            )}
            {me && !me.listed && (
              <Note k="wait" icon="lock" title="This wallet is not on this case's backer list" id="not-listed">
                <p>Only the wallets fixed when the case was listed can deposit. You can follow every step and every payment.</p>
              </Note>
            )}
            {me?.listed && tok.data && !tok.data.exists && (
              <Note k="wait" icon="wal" title={`Add ${v.cfg.asset.code} to this wallet first`}>
                <p><Link to="/">Go to set-up</Link>: one click.</p>
              </Note>
            )}
            <Risks />
            <div className="card">
              <div className="field">
                <label htmlFor="amt">Amount in TUSDC</label>
                <div className={`input ${over || tooMuch ? "bad" : ""}`}>
                  <input id="amt" inputMode="decimal" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="0.00" disabled={!canDeposit} data-testid="amount" />
                  <span>TUSDC</span>
                </div>
                {over ? (
                  <p className="help bad"><Icon n="alert" />Only {amount(room)} is left before the target. Enter {amount(room)} or less.</p>
                ) : tooMuch ? (
                  <p className="help bad"><Icon n="alert" />Your wallet holds {amount(tok.data!.balance)}.</p>
                ) : (
                  <p className="help">Room before the target: <b className="num">{amount(room)}</b>{tok.data?.exists ? <> · In your wallet: <b className="num">{amount(tok.data.balance)}</b></> : null}</p>
                )}
              </div>
              <div className="quick">
                {[5n, 10n].map((n) => (
                  <button key={String(n)} type="button" disabled={!canDeposit} onClick={() => setTyped(`${n}.00`)}>{`${n}.00`}</button>
                ))}
                <button type="button" disabled={!canDeposit} onClick={() => setTyped(amount(room).replace(/,/g, ""))}>All the room: {amount(room)}</button>
              </div>
            </div>
            <div className="card soft">
              <Kv k="To" v="Case funding contract" />
              <Kv k="Not to" v="Kalki or the law firm" />
              <Kv k="Platform fee" v="0" />
            </div>
            <button className="btn full" disabled={!canDeposit || !amt || amt <= 0n || over || !!tooMuch || !!busy} onClick={() => setSheet(true)} data-testid="review-deposit">
              Review deposit
            </button>
            {!me && <Link className="btn sec full" to="/">Connect a wallet to deposit</Link>}
          </>
        )}

        {v.stage === "refunds" && me && (
          <>
            <button className="btn full" disabled={!refundable || !!busy || stale} onClick={() => run("refund")} data-testid="take-back">
              {busy ? busyWords : refundable ? `Take back ${amount(me.backer.deposit)} TUSDC` : "Nothing to take back"}
            </button>
            <p className="why"><Icon n="lock" />Paid only to the wallet that deposited. Refunds never need a current approval.</p>
          </>
        )}

        {v.state.funded && me && (
          <>
            <button
              className="btn full"
              disabled={v.stage !== "claims" || me.claimable <= 0n || !!busy || stale}
              onClick={() => run("claim")}
              data-testid="claim"
            >
              {busy ? busyWords : v.stage === "claims" && me.claimable > 0n ? `Claim ${amount(me.claimable)} TUSDC` : "Claim"}
            </button>
            {v.stage !== "claims" ? (
              <p className="why"><Icon n="clock" />Claims open when the result is final, or on the end date.</p>
            ) : me.claimable <= 0n ? (
              <p className="why"><Icon n="clock" />Nothing to claim now. Your part grows if the law firm pays in or a step comes back.</p>
            ) : (
              <p className="why"><Icon n="lock" />Paid only to the wallet that deposited. Nobody else can claim it for you.</p>
            )}
          </>
        )}

        <Terms v={v} />
        <Endings v={v} />
      </div>

      {sheet && me && amt !== null && (
        <>
          <div className="dim" onClick={() => !busy && setSheet(false)} />
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="confirm-h" data-testid="confirm-sheet">
            <div className="grab" />
            <h2 id="confirm-h">Confirm your deposit</h2>
            <Kv k="Amount" v={`${amount(amt)} TUSDC`} />
            <Kv k="To" v={<>Case funding contract <Addr a={v.cfg.case} /></>} />
            <Kv k="From" v={<Addr a={me.address} />} />
            <Kv k="Network" v="Stellar testnet" />
            <Kv k="Platform fee" v="0" />
            <p style={{ fontSize: 15, margin: "12px 0 0" }}>
              After this, the money leaves the contract only by the terms you read: to the step escrow, or back to backers. Your wallet shows the same amount
              and contract.
            </p>
            {act?.error && <Note k="err" icon="alert" title="Not sent"><p>{act.error}</p></Note>}
            <button className="btn full" onClick={() => run("deposit", amt)} disabled={!!busy} data-testid="sign-deposit" autoFocus>
              <Icon n="wal" />
              {busy ? busyWords : "Sign in your wallet"}
            </button>
            <button className="btn sec full" onClick={() => setSheet(false)} disabled={!!busy}>Back</button>
          </div>
        </>
      )}
    </div>
    </>
  );
}
