import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { explorer } from "../lib/config";
import { short } from "../lib/format";

export function Kv({ k, v, id }: { k: ReactNode; v: ReactNode; id?: string }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <span className="num" data-testid={id}>{v}</span>
    </div>
  );
}

const CHIP_ICON: Record<string, IconName> = { ok: "ok", out: "key", wait: "clock", ret: "ret", risk: "alert", team: "lock" };

export function Chip({ k, children, label }: { k: "ok" | "out" | "wait" | "ret" | "risk" | "team"; children: ReactNode; label?: string }) {
  return (
    <span className={`chip c-${k}`} aria-label={label}>
      <Icon n={CHIP_ICON[k]} />
      {children}
    </span>
  );
}

export function Note({ k, icon, title, children, id }: { k: "risk" | "err" | "ok" | "wait" | "ret"; icon: IconName; title: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <div className={`note ${k}`} role={k === "err" ? "alert" : undefined} data-testid={id}>
      <h3>
        <Icon n={icon} />
        {title}
      </h3>
      {children}
    </div>
  );
}

export function Dot({ k, n }: { k: "ok" | "out" | "wait" | "ret"; n?: number }) {
  const icon: IconName | null = k === "ok" ? "ok" : k === "out" ? "key" : k === "ret" ? "ret" : null;
  return <span className={`dot d-${k}`}>{icon ? <Icon n={icon} /> : n}</span>;
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="ext" href={href} target="_blank" rel="noreferrer">
      {children}
      <Icon n="ext" />
      <span className="sr"> (opens in a new tab)</span>
    </a>
  );
}

export function TxLink({ hash, ledger, label = "tx" }: { hash?: string; ledger?: number; label?: string }) {
  if (hash) return <Ext href={explorer.tx(hash)}>{`${label} ${hash.slice(0, 4)}…${hash.slice(-4)}`}</Ext>;
  if (ledger) return <Ext href={explorer.ledger(ledger)}>{`ledger ${ledger.toLocaleString("en-US")}`}</Ext>;
  return null;
}

export function Addr({ a }: { a: string }) {
  return (
    <span className="mono" title={a}>
      {short(a)}
    </span>
  );
}
