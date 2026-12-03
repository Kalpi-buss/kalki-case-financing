import { useState } from "react";
import { useWallet } from "../lib/wallet";

/** Asks for a team-held testnet key. Loaded only in builds with VITE_PRACTICE_KEY_WALLET=1. */
export default function KeyPrompt() {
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
