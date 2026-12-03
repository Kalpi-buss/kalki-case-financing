import { useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Addr, Dot, Ext, Kv, Note, TxLink } from "../components/ui";
import { explorer, loadCases, NETWORK, type CaseConfig } from "../lib/config";
import { plainError } from "../lib/errors";
import { amount } from "../lib/format";
import { accountInfo, buildTrustline, sendSigned, trustline } from "../lib/rpc";
import { useLoad } from "../lib/useLoad";
import { PRACTICE_KEY_WALLET, useWallet } from "../lib/wallet";

type AssetRow = CaseConfig["asset"] & { usedBy: string[] };

function assetsOf(cases: CaseConfig[]): AssetRow[] {
  const m = new Map<string, AssetRow>();
  for (const c of cases) {
    const k = `${c.asset.code}:${c.asset.issuer}`;
    const row = m.get(k) ?? { ...c.asset, usedBy: [] };
    row.usedBy.push(c.title);
    m.set(k, row);
  }
  return [...m.values()];
}

function AssetLine({ a, address, xlm, onDone }: { a: AssetRow; address: string; xlm: bigint; onDone: () => void }) {
  const t = useLoad(() => trustline(address, a.code, a.issuer), [address, a.code, a.issuer]);
  const [busy, setBusy] = useState<"" | "wallet" | "network">("");
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState<{ hash: string; ledger: number }>();
  const w = useWallet();
  const add = async () => {
    setErr(undefined);
    try {
      setBusy("wallet");
      const unsigned = await buildTrustline(address, a.code, a.issuer);
      const signed = await w.sign(unsigned);
      setBusy("network");
      const r = await sendSigned(signed);
      setDone(r);
      t.reload();
      onDone();
    } catch (e) {
      setErr(plainError(e));
    } finally {
      setBusy("");
    }
  };
  const has = t.data?.exists;
  const lowXlm = xlm < 15_000_000n; // 1.5 test XLM: base reserve plus the 0.5 for the trustline, plus fees
  return (
    <div className="card" data-testid={`asset-${a.issuer.slice(0, 6)}`}>
      <h3>
        {a.code} <span className="small" style={{ fontWeight: 400 }}>for {a.usedBy.join(", ")}</span>
      </h3>
      <Kv k={`${a.code} in this wallet`} v={t.loading && !t.data ? "Reading…" : has ? amount(t.data!.balance) : "not added"} id="token-balance" />
      <p className="small" style={{ margin: "8px 0 0" }}>
        Issuer: practice test token issued by the team, <Ext href={explorer.account(a.issuer)}><Addr a={a.issuer} /></Ext>. The replay uses Circle's
        test USDC instead.
      </p>
      {done && (
        <Note k="ok" icon="ok" title={`${a.code} added`} id="trustline-done">
          <p>
            Added at ledger {done.ledger.toLocaleString("en-US")}. <TxLink hash={done.hash} label="View transaction" />
          </p>
        </Note>
      )}
      {err && (
        <Note k="err" icon="alert" title="Not added">
          <p>{err}</p>
        </Note>
      )}
      {t.data && !has && (
        <>
          {lowXlm && (
            <Note k="err" icon="alert" title="Your wallet needs test XLM first">
              <p>
                Adding a token keeps 0.5 test XLM as a reserve. Get free test XLM from <Ext href={`${NETWORK.friendbot}/?addr=${address}`}>Friendbot</Ext>, then
                reload this page.
              </p>
            </Note>
          )}
          <button className="btn" onClick={add} disabled={!!busy || lowXlm} data-testid="add-trustline">
            <Icon n="ok" />
            {busy === "wallet" ? "Sign in your wallet…" : busy === "network" ? "Adding. Waiting for the network…" : `Add ${a.code}`}
          </button>
          <p className="help">One click. Your wallet asks you to sign. It uses 0.5 test XLM as a reserve, returned if you remove it.</p>
        </>
      )}
      {has && (
        <p className="small" style={{ margin: "10px 0 0" }}>
          Practice {a.code} comes from the team and has no value. To get some, send the team this wallet's address.
        </p>
      )}
    </div>
  );
}

export function Setup() {
  const w = useWallet();
  const cases = useLoad(loadCases, []);
  const acct = useLoad(() => (w.address ? accountInfo(w.address) : Promise.resolve(null)), [w.address]);
  const connected = w.phase === "connected" && !!w.address;
  const assets = cases.data ? assetsOf(cases.data) : [];
  const [copied, setCopied] = useState(false);

  return (
    <div className="cols">
      <div>
        <h1>Back one court case, step by step</h1>
        <p className="sub" style={{ fontSize: 17 }}>
          Each step's money moves only when the court writes the entry and a person outside the team releases it. Backers are repaid only from what the
          case recovers. Here you practise the whole route with test tokens.
        </p>
        <div className="card soft">
          <ol className="steps">
            <li><Dot k="ok" /><div className="st"><b>You deposit</b><span className="m">Into the case funding contract. Not to Kalki, not to the law firm.</span></div></li>
            <li><Dot k="wait" n={2} /><div className="st"><b>The court writes an entry</b><span className="m">A public, numbered, dated entry on the court record. Practice steps have none.</span></div></li>
            <li><Dot k="out" /><div className="st"><b>An outside person releases the step</b><span className="m">After 2 of 3 signers approve. The team can approve but never release. In practice the outside people are team stand-in keys.</span></div></li>
            <li><Dot k="ret" /><div className="st"><b>You are repaid in proportion</b><span className="m">From the backers' part of a recovery. If a step does not happen, its money comes back.</span></div></li>
          </ol>
        </div>

        <h2 style={{ marginTop: 24 }}>Set up your wallet</h2>
        <p className="sub">Two steps. Kalki never holds your keys and never sees them.</p>
        <div className="card soft" style={{ padding: "8px 16px" }}>
          <ol className="steps">
            <li>
              {connected ? <Dot k="ok" /> : <Dot k="wait" n={1} />}
              <div className="st">
                <b>Connect a Stellar wallet</b>
                <span className="m" data-testid="connect-status">
                  {connected ? <>Connected: <Addr a={w.address!} /> on Testnet{w.walletName ? ` with ${w.walletName}` : ""}</> : "Freighter, xBull, Albedo, LOBSTR, Hana and others"}
                </span>
              </div>
            </li>
            <li>
              <Dot k="wait" n={2} />
              <div className="st"><b>Add the test token</b><span className="m">One click per token. Practice listings use TUSDC.</span></div>
            </li>
          </ol>
        </div>

        {w.phase === "waiting" && (
          <>
            <Note k="wait" icon="clock" title={`Approve the connection in ${w.walletName ?? "your wallet"}`}>
              <p>Your wallet shows the request. This page sees only your public address.</p>
            </Note>
            <button className="btn sec" onClick={w.cancel}>Cancel</button>
          </>
        )}
        {w.phase === "wrong-network" && (
          <>
            <Note k="err" icon="alert" title="Your wallet is not on the Stellar test network">
              <p>This app runs on Testnet only. Switch your wallet to Testnet, then try again. Nothing was sent.</p>
            </Note>
            <button className="btn" onClick={() => w.disconnect()}>Try again</button>
          </>
        )}
        {w.phase === "error" && (
          <Note k="err" icon="alert" title="Not connected">
            <p>{w.error}</p>
          </Note>
        )}
        {(w.phase === "idle" || w.phase === "error") && (
          <>
            <div className="wlist" data-testid="wallet-list">
              {w.wallets.map((x) => (
                <button key={x.id} onClick={() => w.connect(x.id)} disabled={!x.isAvailable} data-testid={`wallet-${x.id}`}>
                  <span>{x.name}</span>
                  <em>{x.isAvailable ? "available" : "not installed"}</em>
                </button>
              ))}
              {!w.wallets.length && <p className="small">Looking for wallets…</p>}
            </div>
            <p className="help">
              No wallet yet? <Ext tall href="https://www.freighter.app/">Get Freighter</Ext>. Or <Link className="tall" to="/cases">follow cases without a wallet</Link>.
              {PRACTICE_KEY_WALLET && " This build also offers a practice key wallet, for team-held test wallets only."}
            </p>
          </>
        )}

        {connected && (
          <>
            <div className="card" style={{ marginTop: 16 }}>
              <Kv k="Test XLM for fees" v={acct.data ? amount(acct.data.xlm) : "Reading…"} id="xlm-balance" />
              <Kv k="Your address" v={<Addr a={w.address!} />} />
              <button
                className="linkbtn"
                onClick={() => {
                  navigator.clipboard?.writeText(w.address!).then(() => setCopied(true), () => setCopied(false));
                }}
              >
                {copied ? "Address copied" : "Copy address"}
              </button>
              {acct.data && !acct.data.exists && (
                <Note k="err" icon="alert" title="This wallet is not on testnet yet">
                  <p>
                    Get free test XLM from <Ext href={`${NETWORK.friendbot}/?addr=${w.address}`}>Friendbot</Ext>, then reload.
                  </p>
                </Note>
              )}
            </div>
            {acct.data?.exists && assets.map((a) => <AssetLine key={a.issuer} a={a} address={w.address!} xlm={acct.data!.xlm} onDone={acct.reload} />)}
            <Link className="btn" to="/cases" data-testid="see-cases">See the cases</Link>
            <button className="btn sec" onClick={() => w.disconnect()}>Disconnect</button>
          </>
        )}
      </div>
      <div>
        <div className="card soft">
          <h3>Why add a token?</h3>
          <p className="small">
            A Stellar wallet holds only the assets it trusts. Adding the test token lets it hold that token and nothing else changes. You can remove it
            when the balance is zero.
          </p>
        </div>
        <div className="card soft">
          <h3>What Kalki sees</h3>
          <p className="small">Your public address. Never your secret key, never your name. Nothing is stored about you.</p>
        </div>
        <div className="card soft">
          <h3>Who holds what</h3>
          <p className="small">
            The case funding contract holds deposits. The step escrow holds each step until an outside person releases it. Kalki's site holds no key and no
            money.
          </p>
        </div>
      </div>
    </div>
  );
}
