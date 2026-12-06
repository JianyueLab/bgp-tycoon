import { DEFAULT_COMPANY } from "@bgp-tycoon/game/names";
import { hasCatalogue, LOCALE_NAMES, type Locale, type Text } from "@bgp-tycoon/i18n";
import { loadCatalogue } from "@bgp-tycoon/i18n/lazy";
import { MANUAL_HOME, resolveLink } from "@bgp-tycoon/manual/core";
import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { LocaleContext, translator, useT } from "./i18n.tsx";
import { GameOver } from "./apps/GameOver.tsx";
import { Ending } from "./apps/Ending.tsx";
import { AppSlot, Board, Browser, Calendar, Catalogue, Dcim, Finance, Ipam, Mail, Manual, MapApp, Monitor, Notes, Okr, Saves, Settings, Terminal, Tickets, Todo } from "./apps/lazy.tsx";
import type { Client, MailView, TodoLink, View } from "./rpc.ts";
import { AUTOSAVE, loadSlot, saveSlot, type SaveStore } from "./save.ts";
import { DEFAULT_SETTINGS, normalizeSettings, settingsStyle, slotSettings, type Settings as S } from "./settings.ts";
import { Boot } from "./wm/Boot.tsx";
import { DesktopIcons } from "./wm/DesktopIcons.tsx";
import { initialWm, openOrder, wmReducer, type Win, type WmAction, type WmState } from "./wm/state.ts";
import { Taskbar, type MenuItem } from "./wm/Taskbar.tsx";
import { Tour, TOUR } from "./wm/Tour.tsx";
import { isCloseShortcut, Window } from "./wm/Window.tsx";
import { Confirm } from "./wm/Confirm.tsx";
import { unsavedFiles } from "./apps/terminal/unsaved.ts";
import { useConfirmUnsaved } from "./apps/terminal/UnsavedConfirm.tsx";

/** Most days one Skip days ends; it stops earlier on new mail or a critical alert. */
export const SKIP_DAYS = 30;

type Advance = "endDay" | "skipDays";

/** Apps in the Apps menu: window title (stored in English; shown as `app.<app>`) and size. Terminal opens a new window each time; the others focus an open one. */
const LAUNCHER = [
  { app: "terminal", title: "Terminal", rect: { w: 680, h: 420 } },
  { app: "mail", title: "Mail", rect: { w: 620, h: 480 } },
  { app: "browser", title: "Browser", rect: { w: 860, h: 580 } },
  { app: "dcim", title: "DCIM", rect: { w: 920, h: 620 } },
  { app: "monitor", title: "Monitor", rect: { w: 720, h: 520 } },
  { app: "map", title: "Map", rect: { w: 900, h: 620 } },
  { app: "finance", title: "Finance", rect: { w: 820, h: 520 } },
  { app: "okr", title: "OKR", rect: { w: 680, h: 480 } },
  { app: "board", title: "Board", rect: { w: 760, h: 520 } },
  { app: "tickets", title: "Tickets", rect: { w: 820, h: 560 } },
  { app: "todo", title: "Todo", rect: { w: 600, h: 460 } },
  { app: "ipam", title: "IPAM", rect: { w: 820, h: 540 } },
  { app: "catalogue", title: "Catalogue", rect: { w: 600, h: 500 } },
  { app: "notes", title: "Notes", rect: { w: 640, h: 460 } },
  { app: "calendar", title: "Calendar", rect: { w: 860, h: 560 } },
  { app: "manual", title: "Manual", rect: { w: 800, h: 560 } },
  { app: "settings", title: "Settings", rect: { w: 340, h: 260 } },
] as const;
type Launched = (typeof LAUNCHER)[number]["app"];

/** Apps with a desktop icon: the ones a player opens daily; the rest are in Start → Apps. Icons fill columns top to bottom. */
const DESKTOP_APPS: readonly Launched[] = ["terminal", "mail", "browser", "dcim", "monitor", "map", "finance", "tickets", "todo", "notes", "manual"];

/** The manual page behind each window's Help button. */
export const HELP_PAGES: Record<string, string> = {
  terminal: "app-terminal",
  mail: "app-mail",
  saves: "app-saves",
  settings: "app-settings",
  dcim: "app-dcim",
  monitor: "app-monitor",
  map: "app-map",
  okr: "app-okr",
  board: "board",
  browser: "app-browser",
  finance: "app-finance",
  tickets: "app-tickets",
  todo: "app-todo",
  catalogue: "app-catalogue",
  notes: "app-notes",
  manual: "app-manual",
  ipam: "app-ipam",
  calendar: "app-calendar",
};

/** Windows of a new game: the inbox with the welcome mail. */
export const NEW_GAME_LAYOUT: WmState = wmReducer(initialWm, { type: "open", app: "mail", title: "Mail", rect: { w: 620, h: 480 } });

export const randomSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** The Mail app's list while no game is loaded: one array, so the app does not reload on every render. */
const NO_MAIL: readonly MailView[] = [];

/** Shown instead of the desktop when the game cannot start (worker failed, saves unreadable). */
export function Fatal({ error, onReload = () => location.reload() }: { error: unknown; onReload?: () => void }) {
  const t = useT();
  return (
    <div className="desktop">
      <div className="fatal bevel" role="alert">
        <p>{t("fatal.title")}</p>
        <pre>{error instanceof Error ? error.message : String(error)}</pre>
        <button type="button" onClick={onReload}>
          {t("fatal.reload")}
        </button>
      </div>
    </div>
  );
}

export function App({
  client,
  store,
  initialLayout = initialWm,
  initialSettings = DEFAULT_SETTINGS,
  initialLocale = "en",
  onLocaleChange,
  initialNotice = null,
  onSettingsChange,
  autosaveDelayMs = 1000,
  askCompany = (message, fallback) => window.prompt(message, fallback),
  newSeed = randomSeed,
  boot = false,
}: {
  client: Client;
  store: SaveStore;
  initialLayout?: WmState;
  initialSettings?: S;
  /** The desktop's language, its catalogue already loaded; kept apart from `settings`, which save slots carry. */
  initialLocale?: Locale;
  onLocaleChange?: (l: Locale) => void;
  /** Shown in a banner until dismissed, e.g. that the autosave could not be restored. */
  initialNotice?: Text | null;
  onSettingsChange?: (s: S) => void;
  /** Quiet time after a change before the autosave slot is written. */
  autosaveDelayMs?: number;
  /** Asks to start over and for the company's name; `null` cancels. */
  askCompany?: (message: string, fallback: string) => string | null;
  newSeed?: () => number;
  /** Shows the NetOS boot screen first (the real page; tests start on the desktop). */
  boot?: boolean;
}) {
  const [wm, wmDispatch] = useReducer(wmReducer, initialLayout);
  // Where the desktop icon area ends: windows open to the right of it.
  const iconsWidth = useRef<number | undefined>(undefined);
  const dispatch = useCallback((a: WmAction) => wmDispatch(a.type === "open" && iconsWidth.current !== undefined ? { ...a, left: iconsWidth.current } : a), []);
  const onIconsWidth = useCallback((width: number) => void (iconsWidth.current = width), []);
  const [booting, setBooting] = useState(boot);
  const endBoot = useCallback(() => setBooting(false), []);
  const [view, setView] = useState<View | null>(null);
  const { confirmUnsaved, dialog: unsavedDialog } = useConfirmUnsaved(view?.devices ?? []);
  /** Closes a window; a Terminal window with unsaved editor files asks first. */
  const closeWindow = async (w: Win) => {
    if (w.app === "terminal" && !(await confirmUnsaved({ window: w.id }))) return;
    dispatch({ type: "close", id: w.id });
  };
  // Leaving the page with unsaved editor files makes the browser ask.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (unsavedFiles().length > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);
  // Alt+W with the keyboard focus outside every window (after a click on the taskbar or a desktop icon) closes the
  // focused window; inside a window, the window's own handler closes it and marks the event handled.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isCloseShortcut(e) || e.defaultPrevented || wm.focused === null) return;
      e.preventDefault();
      const w = wm.windows.find((x) => x.id === wm.focused);
      if (w) void closeWindow(w);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wm.focused, wm.windows]);
  const [settings, setSettings] = useState(initialSettings);
  const [locale, setLocale] = useState(initialLocale);
  const [notice, setNotice] = useState(initialNotice);
  const t = translator(locale);
  /** The language picked last: a catalogue that arrives after the player picked another is not applied. */
  const picked = useRef(initialLocale);
  /** Switches the language, loading its catalogue first (only `en` is bundled). */
  const changeLocale = (l: Locale) => {
    picked.current = l;
    if (hasCatalogue(l)) return setLocale(l);
    void loadCatalogue(l).then(
      () => picked.current === l && setLocale(l),
      (e: unknown) => setNotice({ key: "notice.localeFailed", params: { language: LOCALE_NAMES[l], error: e instanceof Error ? e.message : String(e) } }),
    );
  };
  /** Bumped by every load: windows remount, so no terminal keeps a session or an open file from the old game. */
  const [loads, setLoads] = useState(0);
  /** The player closed the game-over screen to look around the bankrupt game. */
  const [lookAround, setLookAround] = useState(false);
  /** Step of the desktop tour on screen; it starts on its own until the player finishes or skips it once. */
  const [tour, setTour] = useState<number | null>(initialSettings.tourDone ? null : 0);
  const endTour = () => {
    setTour(null);
    setSettings((s) => ({ ...s, tourDone: true }));
  };
  /** Replaces the windows after the worker switched games. */
  const switchTo = (layout: WmState) => {
    dispatch({ type: "replace", state: layout });
    setLoads((n) => n + 1);
    setLookAround(false);
  };
  const newGame = async () => {
    if (!(await confirmUnsaved("all"))) return;
    const company = askCompany(t("notice.confirmNewGame"), DEFAULT_COMPANY);
    if (company === null) return;
    try {
      await store.delete(AUTOSAVE);
      await client.newGame(newSeed(), company);
      switchTo(NEW_GAME_LAYOUT);
    } catch (e) {
      setNotice({ key: "notice.newGameFailed", params: { error: e instanceof Error ? e.message : String(e) } });
    }
  };

  useEffect(() => onSettingsChange?.(settings), [settings, onSettingsChange]);
  useEffect(() => {
    document.documentElement.lang = locale;
    onLocaleChange?.(locale);
    void client.setLocale(locale);
  }, [locale, onLocaleChange, client]);

  useEffect(() => {
    const off = client.onView(setView);
    void client.view().then(setView);
    return off;
  }, [client]);

  // Autosave shortly after the game, the layout or the settings change.
  useEffect(() => {
    if (!view) return;
    const t = setTimeout(() => void saveSlot(client, store, AUTOSAVE, wm, settings).catch((e: unknown) => console.error("autosave failed", e)), autosaveDelayMs);
    return () => clearTimeout(t);
  }, [view, wm, settings, client, store, autosaveDelayMs]);

  /** Focuses the first window matching `match`, or opens a new one. */
  const focusOrOpen = (match: (w: Win) => boolean, open: Extract<WmAction, { type: "open" }>) => {
    const existing = wm.windows.find(match);
    dispatch(existing ? { type: "focus", id: existing.id } : open);
  };
  const openSaves = () => focusOrOpen((w) => w.app === "saves", { type: "open", app: "saves", title: "Saves", rect: { w: 440, h: 280 } });
  const openManual = (slug: string, anchor?: string) => {
    // A new `nav` makes the Manual navigate even when asked for the page it was opened on.
    const props = { slug, anchor: anchor ?? "", nav: String(Date.now()) };
    const existing = wm.windows.find((w) => w.app === "manual");
    dispatch(existing ? { type: "show", id: existing.id, props } : { type: "open", app: "manual", title: "Manual", props, rect: { w: 800, h: 560 } });
  };
  const openTicket = (ticket: string) => {
    const props = { ticket, nav: String(Date.now()) };
    const existing = wm.windows.find((w) => w.app === "tickets");
    dispatch(existing ? { type: "show", id: existing.id, props } : { type: "open", app: "tickets", title: "Tickets", props, rect: { w: 820, h: 560 } });
  };
  /** Opens launcher app `app`: Terminal opens a new window each time, the others focus an open one. */
  const openApp = (app: Launched) => {
    const { title, rect } = LAUNCHER.find((l) => l.app === app)!;
    if (app === "terminal") dispatch({ type: "open", app, title, rect });
    else focusOrOpen((w) => w.app === app, { type: "open", app, title, rect });
  };
  /** End day or Skip days on screen, waiting for OK, with what is still open. */
  const [confirm, setConfirm] = useState<{ kind: Advance; open: Text[] } | null>(null);
  const advance = (kind: Advance) => void (kind === "endDay" ? client.endDay() : client.skipDays(SKIP_DAYS));
  /** Ends the day (or skips days), asking first unless the player turned that off in Settings. */
  const askAdvance = async (kind: Advance) => {
    if (!view) return;
    if (!settings.confirmEndDay) return advance(kind);
    const [monitor, tickets] = await Promise.all([client.monitorView(), client.ticketsView()]);
    const counts = [
      ["confirm.unread", view.unreadMail],
      ["confirm.alerts", monitor.alerts.filter((a) => a.state === "firing").length],
      ["confirm.tickets", tickets.filter((x) => x.state !== "resolved" && x.dueDay <= view.day).length],
    ] as const;
    const open: Text[] = [
      ...counts.flatMap(([key, n]) => (n > 0 ? [{ key, params: { n } }] : [])),
      ...unsavedFiles().map((f) => {
        const at = f.indexOf(":");
        const dev = f.slice(0, at);
        return { key: "confirm.unsaved" as const, params: { file: `${view.devices.find((d) => d.id === dev)?.hostname ?? dev}:${f.slice(at + 1) || t("editor.unnamed")}` } };
      }),
    ];
    setConfirm({ kind, open });
  };
  const menu: MenuItem[] = [
    {
      id: "apps",
      label: t("menu.apps"),
      icon: "programs",
      tour: "start-apps",
      badge: view?.unreadMail ?? 0,
      items: LAUNCHER.map(({ app }) => ({
        id: app,
        label: t(`app.${app}`),
        icon: app,
        tour: `app-${app}`,
        ...(app === "mail" && { badge: view?.unreadMail ?? 0 }),
        onSelect: () => openApp(app),
      })),
    },
    { id: "new", label: t("menu.newGame"), icon: "newGame", divider: true, onSelect: () => void newGame() },
    { id: "saves", label: t("menu.saves"), icon: "saves", onSelect: openSaves },
    { id: "settings", label: t("app.settings"), icon: "settings", onSelect: () => openApp("settings") },
    {
      id: "help",
      label: t("menu.help"),
      icon: "manual",
      items: [
        { id: "manual", label: t("menu.manual"), icon: "manual", onSelect: () => openManual(MANUAL_HOME) },
        { id: "guided", label: t("menu.guided"), checked: view?.guided ?? false, onSelect: () => void (view && client.setGuided(!view.guided)) },
        { id: "tour", label: t("menu.tour"), icon: "tour", onSelect: () => setTour(0) },
      ],
    },
    { id: "end-day", label: t("menu.endDay"), icon: "endDay", tour: "end-day", divider: true, onSelect: () => void askAdvance("endDay") },
    { id: "skip-days", label: t("menu.skipDays"), icon: "skipDays", title: t("menu.skipDaysTitle"), onSelect: () => void askAdvance("skipDays") },
  ];
  /** Shows launcher app `app` with `props` (a fresh `nav` makes it act on them again), opening it when needed. */
  const showApp = (app: "dcim" | "monitor" | "mail" | "calendar", props: Record<string, string>) => {
    const l = LAUNCHER.find((x) => x.app === app)!;
    const existing = wm.windows.find((w) => w.app === app);
    const withNav = { ...props, nav: String(Date.now()) };
    dispatch(existing ? { type: "show", id: existing.id, props: withNav } : { type: "open", app, title: l.title, props: withNav, rect: l.rect });
  };
  const addTodo = (text: string, link: TodoLink) => client.todoAdd(text, link);
  /** Opens what a todo links to: the message in Mail, the ticket, or the alert in Monitor. */
  const openTodoLink = (link: TodoLink) => {
    if (link.kind === "mail") showApp("mail", { mail: link.id });
    else if (link.kind === "ticket") openTicket(link.id);
    else showApp("monitor", { alert: link.id });
  };

  const body = (w: Win) => {
    const close = () => dispatch({ type: "close", id: w.id });
    switch (w.app) {
      case "terminal":
        return (
          <Terminal
            client={client}
            devices={view?.devices ?? []}
            fontSize={settings.fontSize}
            onClose={close}
            windowId={w.id}
            ssh={w.props.ssh}
            onSshUsed={() => dispatch({ type: "show", id: w.id, props: {} })}
          />
        );
      case "mail":
        return (
          <Mail
            mail={view?.mail ?? NO_MAIL}
            onRead={(id) => void client.readMail(id)}
            client={client}
            onOpenTicket={openTicket}
            onHint={(id) => void client.revealHint(id)}
            onManual={(href) => {
              const to = resolveLink(href);
              if (to) openManual(to.slug, to.anchor ?? undefined);
            }}
            onAddTodo={addTodo}
            message={w.props.mail}
            nav={w.props.nav}
          />
        );
      case "settings":
        return <Settings settings={settings} onChange={(s) => setSettings(normalizeSettings(s))} locale={locale} onLocale={changeLocale} />;
      case "saves":
        return (
          <Saves
            store={store}
            onSave={(slot) => saveSlot(client, store, slot, wm, settings)}
            onLoad={async (slot) => {
              if (!(await confirmUnsaved("all"))) return;
              const { layout, settings: restored } = await loadSlot(client, store, slot);
              switchTo(layout);
              setSettings(slotSettings(restored, settings));
            }}
          />
        );
      case "dcim":
        return <Dcim client={client} view={view} onHelp={openManual} focus={w.props.dev} nav={w.props.nav} />;
      case "monitor":
        return <Monitor client={client} view={view} device={w.props.dev} alert={w.props.alert} nav={w.props.nav} onAddTodo={addTodo} />;
      case "browser":
        return <Browser client={client} view={view} url={w.props.url} />;
      case "finance":
        return <Finance client={client} view={view} />;
      case "tickets":
        return <Tickets client={client} view={view} ticket={w.props.ticket} nav={w.props.nav} onAddTodo={addTodo} />;
      case "ipam":
        return <Ipam client={client} view={view} />;
      case "catalogue":
        return <Catalogue client={client} view={view} />;
      case "notes":
        return <Notes client={client} fontSize={settings.fontSize} />;
      case "calendar":
        return <Calendar client={client} view={view} nav={w.props.nav} />;
      case "map":
        return (
          <MapApp
            client={client}
            view={view}
            onDcim={(dev) => showApp("dcim", { dev })}
            onSsh={(ssh) => dispatch({ type: "open", app: "terminal", title: "Terminal", props: { ssh }, rect: LAUNCHER[0].rect })}
            onMonitor={(dev) => showApp("monitor", { dev })}
          />
        );
      case "okr":
        return <Okr client={client} view={view} />;
      case "board":
        return <Board client={client} view={view} />;
      case "todo":
        return <Todo client={client} view={view} onOpen={openTodoLink} />;
      case "manual":
        return <Manual slug={w.props.slug ?? MANUAL_HOME} anchor={w.props.anchor || null} nav={w.props.nav ?? ""} />;
      default:
        return <p>{t("app.notAvailable", { app: w.app })}</p>;
    }
  };

  return (
    <LocaleContext value={locale}>
    <div className="desktop" style={settingsStyle(settings) as CSSProperties}>
      {booting && <Boot onDone={endBoot} />}
      {notice && (
        <div className="notice" role="alert">
          <span>{t.text(notice)}</span>
          <button type="button" onClick={() => setNotice(null)}>
            {t("notice.ok")}
          </button>
        </div>
      )}
      <main className="workspace">
        <DesktopIcons
          icons={DESKTOP_APPS.map((app) => ({ app, label: t(`app.${app}`), ...(app === "mail" && { badge: view?.unreadMail ?? 0 }) }))}
          onOpen={(app) => openApp(app as Launched)}
          onWidth={onIconsWidth}
        />
        {openOrder(wm.windows).map((w) => (
          <Window
            key={`${loads}:${w.id}`}
            win={w}
            z={wm.windows.indexOf(w) + 1}
            focused={w.id === wm.focused}
            dispatch={dispatch}
            scale={settings.scale}
            onHelp={HELP_PAGES[w.app] ? () => openManual(HELP_PAGES[w.app]!) : undefined}
            onClose={() => void closeWindow(w)}
          >
            <AppSlot>{body(w)}</AppSlot>
          </Window>
        ))}
      </main>
      {view?.gameOver && !lookAround && (
        <GameOver
          client={client}
          view={view}
          onNewGame={() => void newGame()}
          onLoad={() => {
            setLookAround(true);
            openSaves();
          }}
          onClose={() => {
            setLookAround(true);
            setNotice({ key: "notice.gameOver" });
          }}
        />
      )}
      {view?.ending && <Ending ending={view.ending} company={view.company} onFreePlay={() => void client.continueFreePlay()} onNewGame={() => void newGame()} />}
      {!booting && view && tour !== null && <Tour step={tour} onStep={setTour} onDone={endTour} />}
      {confirm && (
        <Confirm
          title={t(confirm.kind === "endDay" ? "menu.endDay" : "menu.skipDays")}
          onOk={() => (setConfirm(null), advance(confirm.kind))}
          onCancel={() => setConfirm(null)}
        >
          <p>{confirm.kind === "endDay" ? t("confirm.endDay", { day: view?.day ?? 0 }) : t("confirm.skipDays", { n: SKIP_DAYS })}</p>
          {confirm.open.length > 0 && (
            <>
              <p>{t("confirm.open")}</p>
              <ul>
                {confirm.open.map((x, i) => (
                  <li key={i}>{t.text(x)}</li>
                ))}
              </ul>
            </>
          )}
        </Confirm>
      )}
      {unsavedDialog}
      <Taskbar
        windows={wm.windows}
        focused={wm.focused}
        onWindow={(id) => dispatch({ type: "taskbar", id })}
        menu={menu}
        view={view}
        onAlert={() => openApp("monitor")}
        onTodo={() => openApp("todo")}
        onReminders={() => showApp("calendar", {})}
        forceOpen={!booting && view && tour !== null && TOUR[tour]!.menu ? { sub: TOUR[tour]!.menu === "apps" ? "apps" : null } : null}
      />
    </div>
    </LocaleContext>
  );
}
