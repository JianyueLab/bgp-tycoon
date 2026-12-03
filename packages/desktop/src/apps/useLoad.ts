import { errorMessage } from "@bgp-tycoon/i18n";
import { useEffect, useRef, useState } from "react";
import { useT, type Translator } from "../i18n.tsx";

/** An error's message in the current locale (game errors carry their text across the worker). */
export const errorText = (t: Translator, e: unknown): string => errorMessage(t.locale, e);

/** Loads `load()` on mount, whenever `stamp` changes (pass the game view), and on `reload()`. */
export function useLoad<T>(load: () => Promise<T>, stamp?: unknown): { data: T | null; error: string | null; reload: () => void } {
  const t = useT();
  const [data, setData] = useState<T | null>(null);
  // Kept as thrown, so the message follows a language switch.
  const [failure, setFailure] = useState<{ e: unknown } | null>(null);
  const [n, setN] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let live = true;
    latest.current().then(
      (d) => {
        if (!live) return;
        setData(d);
        setFailure(null);
      },
      (e: unknown) => live && setFailure({ e }),
    );
    return () => {
      live = false;
    };
  }, [stamp, n]);
  return { data, error: failure && errorText(t, failure.e), reload: () => setN((x) => x + 1) };
}
