import { useEffect } from "react";
import { useT } from "../i18n.tsx";

/** How long the boot screen shows before the desktop. */
export const BOOT_MS = 1500;

/** "NetOS" in a 7-row pixel font: one string per row, `#` lit. */
const LOGO = [
  "#   #       #      ###   #### ",
  "##  #       #     #   # #     ",
  "# # #  ###  ####  #   # #     ",
  "# # # #   # #     #   #  ###  ",
  "#  ## ##### #     #   #     # ",
  "#   # #     #  #  #   #     # ",
  "#   #  ###   ##    ###  ####  ",
];

/** The start-up screen: pixel logo and a progress bar; any key or click skips it, reduced motion skips it at once. */
export function Boot({ onDone }: { onDone: () => void }) {
  const t = useT();
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return onDone();
    const timer = setTimeout(onDone, BOOT_MS);
    const skip = () => onDone();
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
  }, [onDone]);
  return (
    <div className="boot" role="status" aria-label={t("boot.label")}>
      <svg className="boot-logo" viewBox={`0 0 ${LOGO[0]!.length} ${LOGO.length}`} shapeRendering="crispEdges" aria-hidden>
        {LOGO.flatMap((row, y) => [...row].map((c, x) => (c === "#" ? <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} /> : null)))}
      </svg>
      <div className="boot-bar" aria-hidden>
        <span style={{ animationDuration: `${BOOT_MS}ms` }} />
      </div>
      <p className="boot-hint">{t("boot.skip")}</p>
    </div>
  );
}
