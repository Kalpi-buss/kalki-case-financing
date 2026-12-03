import type { CaseConfig } from "./config";
import { decode, eventsFromRpc } from "./rpc";

/** One decoded event of the case funding contract or its escrow. */
export type Ev = {
  id: string;
  ledger: number;
  at: string;
  tx: string;
  contract: "case" | "escrow";
  name: string;
  data: Record<string, unknown>;
};

export type EventSource =
  | { kind: "file"; exportedAt: string; lastLedger: number; url: string }
  | { kind: "rpc"; latest: number; oldest: number; reason: string };

export type Loaded = { events: Ev[]; source: EventSource; raw: unknown[] };

// Topic fields of the case funding contract's events, after the event name.
const CASE_TOPICS: Record<string, string> = {
  deposited: "backer",
  refunded: "backer",
  claimed: "backer",
  escrow_funded: "escrow",
  refund_credited: "step",
  result_approved: "signer",
  result_cancelled: "signer",
  pause_set: "by",
};

/** Raw RPC events (XDR) and the CLI's decoded export format, to one shape. */
function normalize(cfg: CaseConfig, e: Record<string, unknown>): Ev | null {
  const contractId = String(e.contractId ?? e.contract_id ?? "");
  if (contractId !== cfg.case && contractId !== cfg.escrow) return null;
  let name: string;
  let data: Record<string, unknown>;
  if (Array.isArray(e.topic)) {
    const topic = (e.topic as string[]).map(decode);
    name = String(topic[0]);
    const v = decode(String(e.value));
    data = { ...((v && typeof v === "object" ? v : { value: v }) as Record<string, unknown>) };
    const key = CASE_TOPICS[name];
    if (key && topic.length > 1) data[key] = topic[1];
  } else {
    name = String((e.prefix_topics as string[])?.[0] ?? e.event_name);
    data = { ...((e.params as Record<string, unknown>) ?? {}) };
  }
  // Outcome arrives as ["Won"] from XDR and as "Won" from the CLI.
  if (Array.isArray(data.outcome)) data.outcome = data.outcome[0];
  return {
    id: String(e.id),
    ledger: Number(e.ledger),
    at: String(e.ledgerClosedAt ?? e.ledger_closed_at ?? ""),
    tx: String(e.txHash ?? e.tx_hash ?? ""),
    contract: contractId === cfg.case ? "case" : "escrow",
    name,
    data,
  };
}

function decodeAll(cfg: CaseConfig, raw: unknown[]): Ev[] {
  return raw
    .map((e) => normalize(cfg, e as Record<string, unknown>))
    .filter((e): e is Ev => e !== null)
    // Listing B uses listing A's escrow address in its terms but never funds it.
    .filter((e) => !(cfg.escrow_unused && e.contract === "escrow"))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * The follow page reads the exported events file (scripts/export_events.py,
 * PR #28) when the listing has one. Otherwise it reads the events live from
 * testnet RPC, which keeps them for about 7 days, and says so on the page.
 */
export async function loadEvents(cfg: CaseConfig): Promise<Loaded> {
  if (cfg.events_file) {
    try {
      const url = `${import.meta.env.BASE_URL}${cfg.events_file.replace(/^\//, "")}`;
      const r = await fetch(url, { cache: "no-store" });
      if (!(r.headers.get("content-type") ?? "").includes("json")) throw new Error("not json");
      if (r.ok) {
        const doc = await r.json();
        return {
          events: decodeAll(cfg, doc.events),
          raw: doc.events,
          source: { kind: "file", exportedAt: doc.exported_at, lastLedger: doc.last_ledger, url },
        };
      }
    } catch {
      /* fall through to RPC */
    }
  }
  const ids = cfg.escrow_unused ? [cfg.case] : [cfg.case, cfg.escrow];
  const got = await eventsFromRpc(ids, cfg.first_ledger);
  return {
    events: decodeAll(cfg, got.events),
    raw: got.events,
    source: {
      kind: "rpc",
      latest: got.latest,
      oldest: got.oldest,
      reason: cfg.events_file ? "The exported events file could not be read." : "No exported events file is published for this listing yet.",
    },
  };
}

const idx = (d: Record<string, unknown>): number[] => ((d.milestone_indices as number[]) ?? []).map(Number);

export type StepTrail = {
  approvals: { by: string; tx: string; at: string; ledger: number }[];
  release?: { by: string; tx: string; at: string; ledger: number; net: bigint; fee: bigint };
  dispute?: { by: string; tx: string; at: string; ledger: number; reason: string };
  returned?: { by: string; tx: string; at: string; ledger: number; amount: bigint; fee: bigint };
  credited?: { by: string; tx: string; at: string; ledger: number; amount: bigint };
};

/** For each step: who approved, who released or returned it, with the transaction. */
export function trails(events: Ev[], steps: number): StepTrail[] {
  const out: StepTrail[] = Array.from({ length: steps }, () => ({ approvals: [] }));
  for (const e of events) {
    const d = e.data;
    if (e.name === "tw_ms_approve") for (const i of idx(d)) out[i]?.approvals.push({ by: String(d.approver), tx: e.tx, at: e.at, ledger: e.ledger });
    if (e.name === "tw_release")
      for (const p of (d.payouts as Record<string, unknown>[]) ?? []) {
        const i = Number(p.index);
        if (out[i]) out[i].release = { by: String(d.release_signer), tx: e.tx, at: e.at, ledger: e.ledger, net: BigInt(p.net_amount as bigint), fee: BigInt(p.trustless_work_fee as bigint) };
      }
    if (e.name === "tw_ms_dispute") for (const i of idx(d)) if (out[i]) out[i].dispute = { by: String(d.signer), tx: e.tx, at: e.at, ledger: e.ledger, reason: String(d.reason ?? "") };
    if (e.name === "tw_disp_resolve") {
      const sum = ((d.distributions as Record<string, unknown>[]) ?? []).reduce((a, x) => a + BigInt(x.amount as bigint), 0n);
      for (const i of idx(d)) if (out[i]) out[i].returned = { by: String(d.dispute_resolver), tx: e.tx, at: e.at, ledger: e.ledger, amount: sum, fee: BigInt((d.trustless_work_fee as bigint) ?? 0n) };
    }
    if (e.name === "refund_credited") {
      const i = Number(d.step);
      if (out[i]) out[i].credited = { by: String(d.signer), tx: e.tx, at: e.at, ledger: e.ledger, amount: BigInt(d.amount as bigint) };
    }
  }
  return out;
}
