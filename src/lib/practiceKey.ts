import { Keypair, TransactionBuilder, authorizeEntry, xdr } from "@stellar/stellar-sdk";
import { ModuleType, type ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { NETWORK } from "./config";

export const PRACTICE_KEY_ID = "practice-key";

/**
 * A wallet for practice only: a TESTNET secret key held in this tab's memory,
 * never stored and never sent anywhere. It lets the team (and the automated
 * test) act as the team-held practice backer wallets without a browser
 * extension. It is built in only when VITE_PRACTICE_KEY_WALLET=1, and it signs
 * nothing for any network but testnet.
 */
export class PracticeKeyModule implements ModuleInterface {
  moduleType = ModuleType.HOT_WALLET;
  productId = PRACTICE_KEY_ID;
  productName = "Practice key (testnet only)";
  productUrl = "https://developers.stellar.org/docs/tools/cli";
  productIcon = "";
  private kp: Keypair | null = null;

  constructor(private ask: () => Promise<string>) {}

  async isAvailable() {
    return true;
  }

  async getAddress() {
    if (!this.kp) {
      const secret = (await this.ask()).trim();
      this.kp = Keypair.fromSecret(secret);
    }
    return { address: this.kp.publicKey() };
  }

  private key(): Keypair {
    if (!this.kp) throw new Error("No practice key is connected.");
    return this.kp;
  }

  async signTransaction(txXdr: string, opts?: { networkPassphrase?: string }) {
    const pass = opts?.networkPassphrase ?? NETWORK.passphrase;
    if (pass !== NETWORK.passphrase) throw new Error("The practice key signs for testnet only.");
    const tx = TransactionBuilder.fromXDR(txXdr, pass);
    tx.sign(this.key());
    return { signedTxXdr: tx.toXDR(), signerAddress: this.key().publicKey() };
  }

  async signAuthEntry(entryXdr: string, opts?: { networkPassphrase?: string }) {
    const pass = opts?.networkPassphrase ?? NETWORK.passphrase;
    if (pass !== NETWORK.passphrase) throw new Error("The practice key signs for testnet only.");
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(entryXdr, "base64");
    const signed = await authorizeEntry(entry, this.key(), 0xffffffff, pass);
    return { signedAuthEntry: signed.toXDR("base64"), signerAddress: this.key().publicKey() };
  }

  async signMessage(): Promise<{ signedMessage: string; signerAddress?: string }> {
    throw new Error("The practice key does not sign messages.");
  }

  async getNetwork() {
    return { network: "TESTNET", networkPassphrase: NETWORK.passphrase };
  }

  async disconnect() {
    this.kp = null;
  }
}
