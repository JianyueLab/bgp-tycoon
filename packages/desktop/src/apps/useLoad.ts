import { useEffect, useRef, useState } from "react";

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Loads `load()` on mount, whenever `stamp` changes (pass the game view), and on `reload()`. */
export function useLoad<T>(load: () => Promise<T>, stamp?: unknown): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let live = true;
    latest.current().then(
      (d) => {
        if (!live) return;
        setData(d);
        setError(null);
      },
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [stamp, n]);
  return { data, error, reload: () => setN((x) => x + 1) };
}
