import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { Networks, type ISupportedWallet, type ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { NETWORK } from "./config";

/** The practice key wallet is in the bundle only when this is set at build time: the import below sits behind it. */
export const PRACTICE_KEY_WALLET = import.meta.env.VITE_PRACTICE_KEY_WALLET === "1";

type Phase = "idle" | "waiting" | "connected" | "wrong-network" | "error";

type Wallet = {
  phase: Phase;
  address?: string;
  walletName?: string;
  error?: string;
  wallets: ISupportedWallet[];
  connect: (id: string) => Promise<void>;
  cancel: () => void;
  disconnect: () => Promise<void>;
  sign: (txXdr: string) => Promise<string>;
  /** Practice key prompt, shown by the app when the practice key wallet asks for a key. */
  keyPrompt: { open: boolean; submit: (secret: string) => void; cancel: () => void };
};

const Ctx = createContext<Wallet | null>(null);

let started = false;
let ready: Promise<void> = Promise.resolve();

export function WalletProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [address, setAddress] = useState<string>();
  const [walletName, setWalletName] = useState<string>();
  const [error, setError] = useState<string>();
  const [wallets, setWallets] = useState<ISupportedWallet[]>([]);
  const [promptOpen, setPromptOpen] = useState(false);
  const pending = useRef<{ resolve: (s: string) => void; reject: (e: Error) => void } | null>(null);
  const attempt = useRef(0);

  useEffect(() => {
    if (!started) {
      started = true;
      ready = (async () => {
        const modules: ModuleInterface[] = defaultModules();
        if (PRACTICE_KEY_WALLET) {
          const { PracticeKeyModule } = await import("./practiceKey");
          modules.unshift(
            new PracticeKeyModule(
              () =>
                new Promise<string>((resolve, reject) => {
                  pending.current = { resolve, reject };
                  setPromptOpen(true);
                }),
            ),
          );
        }
        StellarWalletsKit.init({ modules, network: Networks.TESTNET });
      })();
    }
    ready
      .then(() => StellarWalletsKit.refreshSupportedWallets())
      .then((w) => setWallets(w))
      .catch(() => setWallets([]));
  }, []);

  const connect = useCallback(async (id: string) => {
    const mine = ++attempt.current;
    setError(undefined);
    setPhase("waiting");
    const w = wallets.find((x) => x.id === id);
    setWalletName(w?.name ?? id);
    try {
      StellarWalletsKit.setWallet(id);
      const { address } = await StellarWalletsKit.fetchAddress();
      if (mine !== attempt.current) return;
      let pass: string = NETWORK.passphrase;
      try {
        pass = (await StellarWalletsKit.getNetwork()).networkPassphrase;
      } catch {
        // Some wallets cannot say which network they are on; each transaction names testnet anyway.
      }
      setAddress(address);
      setPhase(pass === NETWORK.passphrase ? "connected" : "wrong-network");
    } catch (e) {
      if (mine !== attempt.current) return;
      const msg = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
      setError(/cancel|reject|denied|closed/i.test(msg) ? "You closed the request. Nothing was sent." : msg);
      setPhase("error");
    }
  }, [wallets]);

  const cancel = useCallback(() => {
    attempt.current++;
    pending.current?.reject(new Error("cancelled"));
    pending.current = null;
    setPromptOpen(false);
    setPhase("idle");
  }, []);

  const disconnect = useCallback(async () => {
    try {
      await StellarWalletsKit.disconnect();
    } catch {
      /* nothing to do */
    }
    setAddress(undefined);
    setWalletName(undefined);
    setPhase("idle");
  }, []);

  const sign = useCallback(
    async (txXdr: string) => {
      const { signedTxXdr } = await StellarWalletsKit.signTransaction(txXdr, {
        networkPassphrase: NETWORK.passphrase,
        address,
      });
      return signedTxXdr;
    },
    [address],
  );

  const value = useMemo<Wallet>(
    () => ({
      phase,
      address,
      walletName,
      error,
      wallets,
      connect,
      cancel,
      disconnect,
      sign,
      keyPrompt: {
        open: promptOpen,
        submit: (s: string) => {
          setPromptOpen(false);
          pending.current?.resolve(s);
          pending.current = null;
        },
        cancel,
      },
    }),
    [phase, address, walletName, error, wallets, connect, cancel, disconnect, sign, promptOpen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWallet outside WalletProvider");
  return w;
}
