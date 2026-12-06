/** The game's clock as a router sees it: every game day the player works at 09:00, and routers run UTC. */
export interface ShellClock {
  /** Game day; day 1 is Monday 5 January 2026. */
  day: number;
  /** Game day the device was racked (uptime counts from it). */
  installedDay: number;
}

export const DEFAULT_CLOCK: ShellClock = { day: 1, installedDay: 1 };

export const gameDate = (day: number): Date => new Date(Date.UTC(2026, 0, 5 + day - 1, 9, 0, 0));

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n: number): string => String(n).padStart(2, "0");

/** GNU date output in the C locale; `fmt` takes %Y %m %d %e %H %M %S %F %T %a %b %Z %%, others stay as typed. */
export function formatDate(d: Date, fmt = "%a %b %e %H:%M:%S %Z %Y"): string {
  return fmt.replace(/%(.)/g, (all, c: string) => {
    switch (c) {
      case "Y":
        return String(d.getUTCFullYear());
      case "m":
        return p2(d.getUTCMonth() + 1);
      case "d":
        return p2(d.getUTCDate());
      case "e":
        return String(d.getUTCDate()).padStart(2, " ");
      case "H":
        return p2(d.getUTCHours());
      case "M":
        return p2(d.getUTCMinutes());
      case "S":
        return p2(d.getUTCSeconds());
      case "F":
        return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
      case "T":
        return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
      case "a":
        return DAYS[d.getUTCDay()]!;
      case "b":
        return MONTHS[d.getUTCMonth()]!;
      case "Z":
        return "UTC";
      case "%":
        return "%";
      default:
        return all;
    }
  });
}

/** procps-ng `uptime` at 09:00 on a device racked at 09:00 `installedDay`; one user, an idle load. */
export function uptimeLine(c: ShellClock): string {
  const days = Math.max(0, c.day - c.installedDay);
  const up = days === 0 ? "0 min" : `${days} day${days === 1 ? "" : "s"}, 0 min`;
  return ` 09:00:00 up ${up},  1 user,  load average: 0.00, 0.01, 0.00`;
}
