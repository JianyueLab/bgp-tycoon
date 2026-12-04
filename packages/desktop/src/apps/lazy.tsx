import { Component, lazy, Suspense, type ReactNode } from "react";
import { useT } from "../i18n.tsx";
import { errorText } from "./useLoad.ts";

// Each app's code loads with its first window, so the desktop starts on the window manager alone.
export const Board = lazy(() => import("./Board.tsx").then((m) => ({ default: m.Board })));
export const Browser = lazy(() => import("./Browser.tsx").then((m) => ({ default: m.Browser })));
export const Calendar = lazy(() => import("./Calendar.tsx").then((m) => ({ default: m.Calendar })));
export const Catalogue = lazy(() => import("./Catalogue.tsx").then((m) => ({ default: m.Catalogue })));
export const Dcim = lazy(() => import("./Dcim.tsx").then((m) => ({ default: m.Dcim })));
export const Finance = lazy(() => import("./Finance.tsx").then((m) => ({ default: m.Finance })));
export const Ipam = lazy(() => import("./Ipam.tsx").then((m) => ({ default: m.Ipam })));
export const Mail = lazy(() => import("./Mail.tsx").then((m) => ({ default: m.Mail })));
export const Manual = lazy(() => import("./Manual.tsx").then((m) => ({ default: m.Manual })));
export const MapApp = lazy(() => import("./Map.tsx").then((m) => ({ default: m.MapApp })));
export const Monitor = lazy(() => import("./Monitor.tsx").then((m) => ({ default: m.Monitor })));
export const Notes = lazy(() => import("./Notes.tsx").then((m) => ({ default: m.Notes })));
export const Okr = lazy(() => import("./Okr.tsx").then((m) => ({ default: m.Okr })));
export const Saves = lazy(() => import("./Saves.tsx").then((m) => ({ default: m.Saves })));
export const Settings = lazy(() => import("./Settings.tsx").then((m) => ({ default: m.Settings })));
export const Terminal = lazy(() => import("./Terminal.tsx").then((m) => ({ default: m.Terminal })));
export const Tickets = lazy(() => import("./Tickets.tsx").then((m) => ({ default: m.Tickets })));
export const Todo = lazy(() => import("./Todo.tsx").then((m) => ({ default: m.Todo })));

type Failure = { error: unknown } | null;

/** "Loading…", or what went wrong, in the app's place. */
function Status({ failure }: { failure: Failure }) {
  const t = useT();
  return <p className={failure ? "app-status error" : "muted"}>{failure ? errorText(t, failure.error) : t("common.loading")}</p>;
}

/**
 * A window's app: "Loading…" while its code or data it waits on loads, and the error in its place if that fails,
 * so one app's chunk failing to load leaves the desktop running.
 */
export class AppSlot extends Component<{ children: ReactNode }, { failure: Failure }> {
  override state: { failure: Failure } = { failure: null };

  static getDerivedStateFromError(error: unknown) {
    return { failure: { error } };
  }

  override render() {
    if (this.state.failure) return <Status failure={this.state.failure} />;
    return <Suspense fallback={<Status failure={null} />}>{this.props.children}</Suspense>;
  }
}
