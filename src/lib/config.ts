// Network settings. Stellar testnet only: there is no mainnet setting anywhere in this app.
export const NETWORK = {
  name: "Testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpcUrl: import.meta.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  friendbot: "https://friendbot.stellar.org",
} as const;

export const DECIMALS = 7;

export type CaseConfig = {
  id: string;
  title: string;
  kind: "practice" | "replay";
  summary: string;
  case: string;
  escrow: string;
  /** Listing B uses listing A's escrow address in its terms and never funds it. */
  escrow_unused?: boolean;
  asset: { code: string; issuer: string; contract: string };
  steps: string[];
  /** A ledger at or before the case's first event, for reading events from RPC. */
  first_ledger: number;
  /** Where the exported events file is served, if the export has run (scripts/export_events.py). */
  events_file?: string;
  /** Where the transactions and refusals of this listing are recorded in the repository. */
  record_url?: string;
};

let cache: Promise<CaseConfig[]> | null = null;

export function loadCases(): Promise<CaseConfig[]> {
  cache ??= fetch(`${import.meta.env.BASE_URL}cases.json`, { cache: "no-store" })
    .then((r) => {
      if (!r.ok) throw new Error(`cases.json: ${r.status}`);
      return r.json();
    })
    .then((d) => d.cases as CaseConfig[]);
  return cache;
}

export const explorer = {
  tx: (h: string) => `${NETWORK.explorer}/tx/${h}`,
  contract: (c: string) => `${NETWORK.explorer}/contract/${c}`,
  account: (a: string) => `${NETWORK.explorer}/account/${a}`,
  ledger: (n: number) => `${NETWORK.explorer}/ledger/${n}`,
};
