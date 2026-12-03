// Writes to a case funding contract go through the generated TypeScript client
// (packages/client). Each listing passes its own contract address; reads use
// src/lib/rpc.ts so they work across contract builds.
import { Client } from "case_funding";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { NETWORK } from "../lib/config";

export type Sent = { hash: string; ledger?: number; value?: bigint };

function client(contractId: string, publicKey: string): Client {
  return new Client({
    contractId,
    networkPassphrase: NETWORK.passphrase,
    rpcUrl: NETWORK.rpcUrl,
    publicKey,
    signTransaction: (xdr, opts) =>
      StellarWalletsKit.signTransaction(xdr, { ...opts, networkPassphrase: NETWORK.passphrase, address: publicKey }),
  });
}

type Assembled = { signAndSend: () => Promise<{ result: unknown; sendTransactionResponse?: { hash: string }; getTransactionResponse?: { status: string; ledger?: number } }> };

async function send(build: Promise<Assembled>, onStage: (s: "wallet" | "network") => void): Promise<Sent> {
  const tx = await build;
  onStage("wallet");
  const sent = await tx.signAndSend();
  onStage("network");
  const r = sent.getTransactionResponse;
  const result = sent.result;
  return {
    hash: sent.sendTransactionResponse?.hash ?? "",
    ledger: r && "ledger" in r ? r.ledger : undefined,
    value: typeof result === "bigint" ? result : undefined,
  };
}

export const caseFunding = {
  deposit: (contractId: string, from: string, amount: bigint, onStage: (s: "wallet" | "network") => void) =>
    send(client(contractId, from).deposit({ from, amount }) as unknown as Promise<Assembled>, onStage),
  refund: (contractId: string, who: string, onStage: (s: "wallet" | "network") => void) =>
    send(client(contractId, who).refund({ who }) as unknown as Promise<Assembled>, onStage),
  claim: (contractId: string, who: string, onStage: (s: "wallet" | "network") => void) =>
    send(client(contractId, who).claim({ who }) as unknown as Promise<Assembled>, onStage),
};
