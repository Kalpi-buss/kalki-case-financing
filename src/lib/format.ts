import { DECIMALS } from "./config";

const UNIT = 10n ** BigInt(DECIMALS);

/** Base units to a plain figure: at least 2 decimals, at most 7, never rounded. */
export function amount(v: bigint | number | string | undefined | null): string {
  if (v === undefined || v === null) return "–";
  const n = BigInt(v);
  const neg = n < 0n;
  const a = neg ? -n : n;
  const whole = (a / UNIT).toLocaleString("en-US");
  let frac = (a % UNIT).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

/** A typed figure to base units, or null if it is not a valid amount. */
export function parseAmount(s: string): bigint | null {
  const t = s.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{0,7})?$/.test(t)) return null;
  const [w, f = ""] = t.split(".");
  return BigInt(w) * UNIT + BigInt(f.padEnd(DECIMALS, "0"));
}

export function short(addr: string | undefined): string {
  if (!addr) return "";
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

export function when(unixSeconds: number | bigint): string {
  const d = new Date(Number(unixSeconds) * 1000);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

export function ledger(n: number | undefined): string {
  return n === undefined ? "–" : n.toLocaleString("en-US");
}

/** "in 12 minutes", "3 hours ago": for deadlines that are near. */
export function relative(unixSeconds: number, nowSeconds: number): string {
  const d = unixSeconds - nowSeconds;
  const a = Math.abs(d);
  const unit = a < 3600 ? ["minute", 60] : a < 172800 ? ["hour", 3600] : ["day", 86400];
  const n = Math.max(1, Math.round(a / (unit[1] as number)));
  const s = `${n} ${unit[0]}${n === 1 ? "" : "s"}`;
  return d >= 0 ? `in ${s}` : `${s} ago`;
}
