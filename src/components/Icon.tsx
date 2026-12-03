// Marks that go with every colour, so no meaning is carried by colour alone.
const P: Record<string, JSX.Element> = {
  ok: <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />,
  key: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="7.5" cy="12" r="4" /><path d="M11.5 12H21M18 12v3.5M21 12v2.5" /></g>,
  clock: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></g>,
  ret: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6L4 11l5 5" /><path d="M4 11h10a6 6 0 0 1 6 6v1" /></g>,
  alert: <g><path d="M12 3.5L2.5 20h19z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /><path d="M12 10v4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /><circle cx="12" cy="17.3" r="1.3" fill="currentColor" /></g>,
  ext: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></g>,
  wal: <g fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M15 12.5h6" /></g>,
  lock: <g fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></g>,
  doc: <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h7" /></g>,
  no: <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="8.5" /><path d="M6 18L18 6" /></g>,
  shield: <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 2.5l8 3v6c0 5-3.4 8.7-8 10.5-4.6-1.8-8-5.5-8-10.5v-6z" /><path d="M8 12.2l2.8 2.8L16.5 9" /></g>,
};

export type IconName = keyof typeof P;

export function Icon({ n }: { n: IconName }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {P[n]}
    </svg>
  );
}
