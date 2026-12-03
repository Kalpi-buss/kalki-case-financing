import type { CaseConfig } from "./config";
import { latestLedger, read } from "./rpc";

export type Outcome = "Won" | "Settled" | "Lost";

export type Terms = {
  token: string;
  escrow: string;
  law_firm: string;
  admin: string;
  pauser: string;
  team: string[];
  outside: string;
  backup: string;
  /** Present from the build with the escrow role check (PR #21 fixes) onwards. */
  resolver?: string;
  backers: string[];
  target: bigint;
  cap: bigint;
  backers_part: bigint;
  fee_bps: number;
  fund_deadline: bigint;
  end_date: bigint;
};

export type State = {
  total: bigint;
  refunded: bigint;
  booked: bigint;
  funded: boolean;
  credited: bigint;
  swept: boolean;
  recovery: bigint;
  claimed: bigint;
};

export type Backer = { deposit: bigint; refunded: boolean; claimed: bigint };
export type Pending = { outcome: Outcome; approvals: string[]; final_at: number };
export type Solvency = { held: bigint; owed: bigint; in_escrow: bigint; solvent: boolean };

export type Milestone = {
  description: string;
  amount: bigint;
  evidence: string;
  receiver: string;
  released: boolean;
  approvals: { approval_count: number; approved_by: string[]; target: number };
  dispute: { is_disputed: boolean; reason: string; resolved: boolean };
};
export type Escrow = { milestones: Milestone[]; roles: Record<string, unknown>; title: string; engagement_id: string };

export type Stage = "deposits" | "awaiting-funding" | "refunds" | "steps" | "result-wait" | "claims";

export type CaseView = {
  cfg: CaseConfig;
  terms: Terms;
  state: State;
  ledger: number;
  now: number;
  pending: Pending | null;
  result: Outcome | null;
  paused: boolean;
  pausedUntil: number | null;
  solvency: Solvency | null;
  escrow: Escrow | null;
  stage: Stage;
  me: null | {
    address: string;
    listed: boolean;
    backer: Backer;
    claimable: bigint;
  };
};

const outcome = (v: unknown): Outcome | null => (Array.isArray(v) ? (v[0] as Outcome) : v ? (v as Outcome) : null);

export function stageOf(t: Terms, s: State, now: number, result: Outcome | null, pending: Pending | null): Stage {
  const deadline = Number(t.fund_deadline);
  const end = Number(t.end_date);
  if (!s.funded) {
    if ((now >= deadline && s.total < t.target) || now >= end) return "refunds";
    if (s.total >= t.target) return "awaiting-funding";
    return "deposits";
  }
  if (result || now >= end) return "claims";
  if (pending && pending.final_at > 0) return "result-wait";
  return "steps";
}

export async function loadCase(cfg: CaseConfig, address?: string): Promise<CaseView> {
  const c = cfg.case;
  const [lg, terms, state, pendingRaw, resultRaw, paused] = await Promise.all([
    latestLedger(),
    read<Terms>(c, "terms"),
    read<State>(c, "state"),
    read<unknown>(c, "pending_result"),
    read<unknown>(c, "result"),
    read<boolean>(c, "paused"),
  ]);
  // Optional reads: paused_until arrives with PR #26; solvency reads the escrow.
  const pausedUntil = await read<bigint>(c, "paused_until").then((v) => Number(v), () => null);
  const solvency = await read<Solvency>(c, "solvency").catch(() => null);
  const escrow = cfg.escrow_unused ? null : await read<Escrow>(cfg.escrow, "get_escrow").catch(() => null);
  const pending = pendingRaw
    ? (() => {
        const p = pendingRaw as { outcome: unknown; approvals: string[]; final_at: bigint };
        return { outcome: outcome(p.outcome)!, approvals: p.approvals, final_at: Number(p.final_at) };
      })()
    : null;
  const result = outcome(resultRaw);
  let me: CaseView["me"] = null;
  if (address) {
    const [backer, claimable] = await Promise.all([
      read<Backer>(c, "backer", { address }),
      read<bigint>(c, "claimable", { address }),
    ]);
    me = { address, listed: terms.backers.includes(address), backer, claimable };
  }
  const now = lg.closeTime;
  return {
    cfg,
    terms,
    state,
    ledger: lg.sequence,
    now,
    pending,
    result,
    paused,
    pausedUntil,
    solvency,
    escrow,
    stage: stageOf(terms, state, now, result, pending),
    me,
  };
}

export const STAGE_WORDS: Record<Stage, string> = {
  deposits: "Taking deposits",
  "awaiting-funding": "Target reached",
  refunds: "Refunds open",
  steps: "Steps under way",
  "result-wait": "Result waiting",
  claims: "Claims open",
};

/** Who an address is, in words. Outside people are stand-ins in practice: no names. */
export function roleOf(t: Terms, a: string, cfg: CaseConfig): { name: string; kind: "outside" | "team" | "multisig" | "firm" | "contract" | "backer" | "other" } {
  const practice = cfg.kind === "practice";
  if (a === t.outside) return { name: practice ? "Outside signer: stand-in (practice)" : "Outside signer", kind: "outside" };
  if (a === t.backup) return { name: practice ? "Named backup: stand-in (practice)" : "Named backup", kind: "outside" };
  const i = t.team.indexOf(a);
  if (i >= 0) return { name: `Team signer ${i + 1}`, kind: "team" };
  if (a === t.resolver) return { name: "Resolver multisig", kind: "multisig" };
  if (a === t.admin) return { name: "Admin multisig", kind: "multisig" };
  if (a === t.law_firm) return { name: "Law firm test account", kind: "firm" };
  if (a === cfg.case) return { name: "Case funding contract", kind: "contract" };
  if (a === cfg.escrow) return { name: "Step escrow", kind: "contract" };
  if (t.backers.includes(a)) return { name: `Backer ${a.slice(0, 4)}…${a.slice(-4)}`, kind: "backer" };
  return { name: `${a.slice(0, 4)}…${a.slice(-4)}`, kind: "other" };
}
