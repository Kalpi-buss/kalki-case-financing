import { lazy, Suspense } from "react";
import { Link, NavLink, Route, Routes, useLocation, useParams } from "react-router-dom";
import { Icon } from "./components/Icon";
import { short } from "./lib/format";
import { PRACTICE_KEY_WALLET, useWallet } from "./lib/wallet";
import { Setup } from "./pages/Setup";
import { Cases } from "./pages/Cases";
import { CasePage } from "./pages/CasePage";

// The practice key prompt is in the bundle only when the practice key wallet is built in.
const KeyPrompt = PRACTICE_KEY_WALLET ? lazy(() => import("./components/KeyPrompt")) : null;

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
      {KeyPrompt && (
        <Suspense fallback={null}>
          <KeyPrompt />
        </Suspense>
      )}
    </>
  );
}

/** A fresh case page per case and tab: it reads the contract again, and the amount typed, the confirm sheet and any result never carry over to another case. */
function CaseRoute({ tab }: { tab: "deposit" | "follow" }) {
  const { id } = useParams();
  return <CasePage key={`${id}/${tab}`} tab={tab} />;
}
