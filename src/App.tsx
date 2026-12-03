import { useState } from "react";
import { Link, NavLink, Route, Routes, useLocation, useParams } from "react-router-dom";
import { Icon } from "./components/Icon";
import { short } from "./lib/format";
import { useWallet } from "./lib/wallet";
import { Setup } from "./pages/Setup";
import { Cases } from "./pages/Cases";
import { CasePage } from "./pages/CasePage";

function KeyPrompt() {
  const { keyPrompt } = useWallet();
  const [s, setS] = useState("");
  if (!keyPrompt.open) return null;
  return (
    <>
      <div className="dim" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="kp-h">
        <div className="grab" />
        <h2 id="kp-h">Practice key (testnet only)</h2>
        <p className="small">
          Paste the testnet secret key of a team-held practice wallet. It stays in this tab's memory, is never stored or sent, and signs for testnet
          only. Never paste a key that holds real money.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            keyPrompt.submit(s);
            setS("");
          }}
        >
          <label className="sr" htmlFor="kp-in">Testnet secret key</label>
          <input id="kp-in" className="secret" type="password" autoComplete="off" value={s} onChange={(e) => setS(e.target.value)} placeholder="S…" />
          <button className="btn full" type="submit">Use this practice key</button>
          <button className="btn sec full" type="button" onClick={keyPrompt.cancel}>Cancel</button>
        </form>
      </div>
    </>
  );
}

export function App() {
  const w = useWallet();
  const loc = useLocation();
  const casesOn = loc.pathname.startsWith("/cases");
  return (
    <>
      <header>
        <div className="top">
          <Link className="brand" to="/">
            <Icon n="shield" />
            Kalki Case Finance
          </Link>
          <nav className="links" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => (isActive ? "on" : "")}>Set up</NavLink>
            <NavLink to="/cases" className={() => (casesOn ? "on" : "")}>Cases</NavLink>
          </nav>
          <Link className="walletbtn" to="/" data-testid="wallet-pill">
            <Icon n="wal" />
            {w.address ? short(w.address) : "Connect"}
          </Link>
        </div>
        <nav className="phnav" aria-label="Main">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "on" : "")}>Set up</NavLink>
          <NavLink to="/cases" className={() => (casesOn ? "on" : "")}>Cases</NavLink>
        </nav>
        <div className="strip" data-testid="practice-strip">
          <Icon n="alert" />
          <span>Practice: test money, stand-in keys for the outside people · Stellar testnet · test USDC has no value</span>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Setup />} />
          <Route path="/cases" element={<Cases />} />
          <Route path="/cases/:id" element={<CaseRoute tab="deposit" />} />
          <Route path="/cases/:id/follow" element={<CaseRoute tab="follow" />} />
          <Route path="*" element={<p>Nothing here. <Link to="/cases">See the cases</Link>.</p>} />
        </Routes>
      </main>
      <KeyPrompt />
    </>
  );
}

/** A fresh case page per case and tab: it reads the contract again, and the amount typed, the confirm sheet and any result never carry over to another case. */
function CaseRoute({ tab }: { tab: "deposit" | "follow" }) {
  const { id } = useParams();
  return <CasePage key={`${id}/${tab}`} tab={tab} />;
}
