import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Loads data, reloads on demand, and keeps the last good copy if a reload fails.
 * When the inputs change (another case, another wallet) the old copy is dropped at once,
 * so a page never shows, or acts on, data that belongs to something else.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const run = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const d = await fn();
      if (mine === seq.current) {
        setData(d);
        setError(undefined);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current) {
      setData(undefined);
      setError(undefined);
    }
    first.current = false;
    run();
  }, [run]);
  return { data, error, loading, reload: run };
}
