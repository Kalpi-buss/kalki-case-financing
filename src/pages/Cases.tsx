import { Link } from "react-router-dom";
import { Chip, Kv, Note } from "../components/ui";
import { loadCases, type CaseConfig } from "../lib/config";
import { loadCase, STAGE_WORDS, type Stage } from "../lib/caseData";
import { amount, when } from "../lib/format";
import { useLoad } from "../lib/useLoad";

export const STAGE_CHIP: Record<Stage, "ok" | "wait" | "ret" | "out"> = {
  deposits: "ok",
  "awaiting-funding": "wait",
  refunds: "ret",
  steps: "wait",
  "result-wait": "wait",
  claims: "ret",
};

function CaseCard({ cfg }: { cfg: CaseConfig }) {
  const v = useLoad(() => loadCase(cfg), [cfg.id]);
  const d = v.data;
  const pct = d ? Number((d.state.total * 100n) / (d.terms.target || 1n)) : 0;
  return (
    <div className="card casecard" data-testid={`case-card-${cfg.id}`}>
      {d ? <Chip k={STAGE_CHIP[d.stage]}>{STAGE_WORDS[d.stage]}</Chip> : <Chip k="wait">Reading…</Chip>}
      <h2>{cfg.title}</h2>
      <p className="sub" style={{ marginBottom: 6 }}>{cfg.summary}</p>
      {v.error && !d && (
        <Note k="err" icon="alert" title="Cannot read this case's contract">
          <p>Try again in a minute.</p>
        </Note>
      )}
      {d && (
        <>
          <div className="meter" aria-hidden="true"><i style={{ width: `${Math.min(100, pct)}%` }} /></div>
          <Kv k="Deposited" v={`${amount(d.state.total)} of ${amount(d.terms.target)}`} />
          <Kv k="Deposits close" v={when(d.terms.fund_deadline)} />
          <Kv k="Who may deposit" v={`${d.terms.backers.length} listed wallets`} />
        </>
      )}
      <Link className="btn sec" to={`/cases/${cfg.id}`} data-testid={`open-${cfg.id}`}>Open listing</Link>
    </div>
  );
}

export function Cases() {
  const cases = useLoad(loadCases, []);
  return (
    <>
      <h1>Cases</h1>
      <p className="sub">Practice listings only. Every figure is read from each case's contract on testnet. Test tokens have no value.</p>
      {cases.error && (
        <Note k="err" icon="alert" title="Cannot load the list of cases">
          <p>{cases.error}</p>
        </Note>
      )}
      <div className="cols3">
        {cases.data?.map((c) => <CaseCard key={c.id} cfg={c} />)}
        <div className="card soft lap">
          <h3>Why only practice listings?</h3>
          <p className="small">
            These run the real contract code with team stand-in keys for the outside people. The replay of one decided US case follows, with the outside
            people signing from their own wallets. Real cases wait for an audit, legal advice and a US anchor. No date is set.
          </p>
        </div>
      </div>
    </>
  );
}
