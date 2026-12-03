import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { NETWORK } from "./config";

export const server = new rpc.Server(NETWORK.rpcUrl);

// Read-only calls are simulated from an empty account; nothing is signed or sent.
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export type Arg = { address: string } | { u32: number } | bigint;

function toScVal(a: Arg): xdr.ScVal {
  if (typeof a === "bigint") return nativeToScVal(a, { type: "i128" });
  if ("address" in a) return new Address(a.address).toScVal();
  return nativeToScVal(a.u32, { type: "u32" });
}

/**
 * Reads a contract by simulating the call. Decoded without the contract's spec,
 * so it reads every build of the case funding contract and the escrow alike.
 */
export async function read<T = unknown>(contractId: string, method: string, ...args: Arg[]): Promise<T> {
  const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(new Contract(contractId).call(method, ...args.map(toScVal)))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const r = (sim as rpc.Api.SimulateTransactionSuccessResponse).result;
  return (r ? scValToNative(r.retval) : undefined) as T;
}

export async function latestLedger(): Promise<{ sequence: number; closeTime: number }> {
  const l = (await server.getLatestLedger()) as unknown as { sequence: number; closeTime?: string };
  return { sequence: l.sequence, closeTime: Number(l.closeTime ?? Math.floor(Date.now() / 1000)) };
}

export type AccountInfo = { exists: boolean; xlm: bigint; subentries: number };

export async function accountInfo(address: string): Promise<AccountInfo> {
  try {
    const a = (await server.getAccountEntry(address)) as unknown as { balance: unknown; numSubEntries: unknown };
    const v = (x: unknown) => (typeof x === "function" ? (x as () => unknown)() : x);
    return { exists: true, xlm: BigInt(String(v(a.balance))), subentries: Number(String(v(a.numSubEntries))) };
  } catch {
    return { exists: false, xlm: 0n, subentries: 0 };
  }
}

export type Trustline = { exists: boolean; balance: bigint };

export async function trustline(address: string, code: string, issuer: string): Promise<Trustline> {
  let r;
  try {
    r = await server.getAssetBalance(address, new Asset(code, issuer), NETWORK.passphrase);
  } catch (e) {
    // The SDK throws, rather than returning empty, when the wallet has no line for this asset.
    if (/trustline .* not found/i.test(String(e))) return { exists: false, balance: 0n };
    throw e;
  }
  if (!r.balanceEntry) return { exists: false, balance: 0n };
  return { exists: true, balance: BigInt(r.balanceEntry.amount) };
}

/** A change-trust transaction for the wallet to sign: one click adds the asset. */
export async function buildTrustline(address: string, code: string, issuer: string): Promise<string> {
  const acct = await server.getAccount(address);
  return new TransactionBuilder(acct, { fee: "1000", networkPassphrase: NETWORK.passphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer) }))
    .setTimeout(180)
    .build()
    .toXDR();
}

/** Sends a signed transaction and waits for its result. */
export async function sendSigned(signedXdr: string): Promise<{ hash: string; ledger: number }> {
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK.passphrase);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("The network refused it (transaction error).");
  for (let i = 0; i < 30; i++) {
    const got = await server.getTransaction(sent.hash);
    if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return { hash: sent.hash, ledger: got.ledger };
    if (got.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error(`The network refused it (transaction ${sent.hash.slice(0, 8)})`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("timeout waiting for the network");
}

export type RawEvent = {
  id: string;
  ledger: number;
  ledgerClosedAt: string;
  contractId: string;
  txHash: string;
  topic: string[];
  value: string;
};

/** Every event of the given contracts from `start`, as long as the RPC still keeps them. */
export async function eventsFromRpc(ids: string[], start: number): Promise<{ events: RawEvent[]; latest: number; oldest: number }> {
  const call = async (params: object) => {
    const r = await fetch(NETWORK.rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getEvents", params }),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j.result;
  };
  const filters = [{ type: "contract", contractIds: ids }];
  const out: RawEvent[] = [];
  let res = await call({ startLedger: start, filters, pagination: { limit: 1000 } });
  out.push(...res.events);
  while (res.events.length === 1000) {
    res = await call({ filters, pagination: { cursor: res.cursor, limit: 1000 } });
    out.push(...res.events);
  }
  return { events: out, latest: res.latestLedger, oldest: res.oldestLedger };
}

export function decode(v: string): unknown {
  return scValToNative(xdr.ScVal.fromXDR(v, "base64"));
}
