import type { Text } from "@bgp-tycoon/i18n";
import { resolveLink, type LocaleManual } from "@bgp-tycoon/manual/core";
import { loadManual } from "@bgp-tycoon/manual/lazy";
import { Suspense, use, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Client, HintView, MailView, TodoLink } from "../rpc.ts";
import { AddTodoButton } from "./Todo.tsx";
import { MailActions, type ActionClient } from "./MailActions.tsx";
import { useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

const NEXT_HINT = ["mailApp.hint.next1", "mailApp.hint.next2", "mailApp.hint.next3"] as const;

/** A manual link's text in the manual's locale: the page title, and the section when the link has an anchor. */
function manualTitle(href: string, manual: LocaleManual): string {
  const to = resolveLink(href);
  const p = to && manual.page(to.slug);
  if (!p) return href;
  const section = to.anchor ? p.headings.find((h) => h.id === to.anchor)?.text : undefined;
  return section ? `${p.title} › ${section}` : p.title;
}

/** A hint's manual links, titled from the manual in the current locale, which loads on first use. */
function HintLinks({ hrefs, onManual }: { hrefs: readonly string[]; onManual: (href: string) => void }) {
  const t = useT();
  const manual = use(loadManual(useDeferredValue(t.locale)));
  return (
    <ul className="mail-hint-links" aria-label={t("mailApp.hint.manual")}>
      {hrefs.map((href) => (
        <li key={href}>
          <button type="button" className="link" onClick={() => onManual(href)}>
            {manualTitle(href, manual)}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Guided mode under a story message: the hint levels revealed so far and a button for the next one. */
export function MailHint({ hint, onReveal, onManual }: { hint: HintView; onReveal: () => void; onManual: (href: string) => void }) {
  const t = useT();
  return (
    <section className="mail-hint" aria-label={t("mailApp.hint.label")}>
      {hint.approach && (
        <p>
          <b>{t("mailApp.hint.approach")}</b> {t.text(hint.approach)}
        </p>
      )}
      {hint.manual && (
        <Suspense fallback={null}>
          <HintLinks hrefs={hint.manual} onManual={onManual} />
        </Suspense>
      )}
      {hint.snippet && <pre className="mail-hint-snippet" aria-label={t("mailApp.hint.snippet")}>{t.text(hint.snippet)}</pre>}
      {hint.level !== 3 && (
        <p className="mail-hint-next">
          <button type="button" onClick={onReveal}>
            {t(NEXT_HINT[hint.level])}
          </button>
          {hint.level === 2 && <span className="muted"> {t("mailApp.hint.snippetNote")}</span>}
        </p>
      )}
    </section>
  );
}

export interface Thread {
  id: string;
  /** Subject of the first message. */
  subject: Text;
  /** Messages in arrival order. */
  messages: MailView[];
  unread: number;
  /** Day of the latest message. */
  day: number;
}

/** Groups mail into threads, newest activity first. */
export function threads(mail: readonly MailView[]): Thread[] {
  const byId = new Map<string, Thread>();
  const order: Thread[] = [];
  for (const m of mail) {
    let t = byId.get(m.thread);
    if (!t) {
      t = { id: m.thread, subject: m.subject, messages: [], unread: 0, day: m.day };
      byId.set(m.thread, t);
      order.push(t);
    }
    t.messages.push(m);
    if (!m.read) t.unread++;
    t.day = m.day;
  }
  // Latest message last in `mail`, so the thread holding it comes first.
  const last = new Map(mail.map((m, i) => [m.thread, i]));
  return order.sort((a, b) => last.get(b.id)! - last.get(a.id)!);
}

const LIST_ITEM = /^ *(?:\d+\.|[-*]) +/;
/** Shortest line taken as hard-wrapped: the game's mail is wrapped near 110 columns, signatures are short. */
const WRAPPED_MIN = 60;

/**
 * Joins hard-wrapped prose lines so the window wraps them at its own width. A line continues the one
 * before when that one was long, both are prose (no column gaps of two spaces), and it starts at the
 * paragraph's or list item's text column. Tables, commands, indented rows (such as one line per upstream),
 * list items and short lines stay as written.
 */
export function reflow(body: string): string {
  const out: string[] = [];
  /** Text column a continuation must start at; -1 when the open line cannot continue. */
  let cont = -1;
  let lastLen = 0;
  for (const line of body.split("\n")) {
    const indent = /^ */.exec(line)![0].length;
    const item = LIST_ITEM.exec(line);
    const prose = line.trim() !== "" && !/\S {2,}\S/.test(line.slice(indent));
    if (prose && !item && indent === cont && lastLen >= WRAPPED_MIN) out[out.length - 1] += ` ${line.slice(indent)}`;
    else {
      out.push(line);
      // Paragraphs start at column 0; an indented line that is not a list item is a row of its own.
      cont = !prose ? -1 : item ? item[0].length : indent === 0 ? 0 : -1;
    }
    lastLen = line.length;
  }
  return out.join("\n");
}

/**
 * Mail app: thread list above, the selected thread below; opening a thread marks it read. With a `client`, messages
 * with an action show its form or button (quote, accept counter-offer, send LOA, open ticket, renew).
 */
export function Mail({
  mail,
  onRead,
  client,
  onOpenTicket = () => {},
  onHint,
  onManual = () => {},
  onAddTodo,
  message,
  nav,
}: {
  mail: readonly MailView[];
  onRead: (id: string) => void;
  client?: ActionClient & Pick<Client, "businessView" | "financeView">;
  onOpenTicket?: (id: string) => void;
  /** Guided mode: reveals the next hint level of a story message. Without it, hints are not shown. */
  onHint?: (mailId: string) => void;
  /** Opens a manual link (`slug.md#anchor`). */
  onManual?: (href: string) => void;
  /** Adds a todo linking back to a message (its "Add to todo" button). */
  onAddTodo?: (text: string, link: TodoLink) => Promise<unknown>;
  /** A message to open (a todo's link); a new `nav` opens it again. */
  message?: string | undefined;
  nav?: string | undefined;
}) {
  const tr = useT();
  const biz = useLoad(() => (client ? client.businessView() : Promise.resolve(null)), mail).data;
  const contracts = useLoad(() => (client ? client.financeView().then((f) => f.contracts) : Promise.resolve(null)), mail).data;
  const list = threads(mail);
  const [selected, setSelected] = useState<string | null>(null);
  /** Message to show first when a thread opens: its first unread one, else its latest. */
  const [focus, setFocus] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const thread = list.find((t) => t.id === selected) ?? null;
  const unread = mail.filter((m) => !m.read).length;

  const open = (t: Thread) => {
    setSelected(t.id);
    setFocus((t.messages.find((m) => !m.read) ?? t.messages.at(-1)!).id);
    for (const m of t.messages) if (!m.read) onRead(m.id);
  };

  // Scrolls only the thread pane (scrollIntoView would also move the desktop).
  useLayoutEffect(() => {
    const pane = threadRef.current;
    const el = focus ? pane?.querySelector(`[data-mail="${focus}"]`) : null;
    if (pane && el) pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  }, [selected, focus]);

  // Opens the thread of `message` once per `nav`, as soon as the message is in the list.
  const shown = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!message || shown.current === nav) return;
    const t = list.find((x) => x.messages.some((m) => m.id === message));
    if (!t) return;
    shown.current = nav;
    setSelected(t.id);
    setFocus(message);
    for (const m of t.messages) if (!m.read) onRead(m.id);
  });

  return (
    <div className="mail">
      <div className="mail-header">
        {tr("mailApp.header", { threads: list.length, unread })}
      </div>
      <ul className="mail-list" role="listbox" aria-label={tr("mailApp.threads")}>
        {list.length === 0 && <li className="mail-empty">{tr("mailApp.none")}</li>}
        {list.map((t) => (
          <li key={t.id} role="option" aria-selected={t.id === selected} className={`mail-row${t.unread ? " unread" : ""}${t.id === selected ? " selected" : ""}`} onClick={() => open(t)} onKeyDown={(e) => e.key === "Enter" && open(t)} tabIndex={0}>
            <span className="mail-from">{tr.text(t.messages.at(-1)!.from).replace(/\s*<[^>]*>$/, "")}</span>
            <span className="mail-subject">
              {tr.text(t.subject)}
              {t.messages.length > 1 && <span className="mail-count"> ({t.messages.length})</span>}
            </span>
            <span className="mail-day">{tr.day(t.day)}</span>
          </li>
        ))}
      </ul>
      <div className="mail-thread" aria-label={tr("mailApp.thread")} ref={threadRef}>
        {thread ? (
          thread.messages.map((m) => (
            <article key={m.id} className="mail-message" data-mail={m.id}>
              <header>
                <div className="mail-message-subject">{tr.text(m.subject)}</div>
                <div>{tr("mailApp.from", { from: m.from })}</div>
                <div>{tr("mailApp.to", { to: m.to })}</div>
                <div>{tr.day(m.day)}</div>
              </header>
              <pre>{reflow(tr.text(m.body))}</pre>
              {m.action && client && <MailActions action={m.action} day={m.day} biz={biz} contracts={contracts} client={client} onOpenTicket={onOpenTicket} />}
              {m.hint && onHint && <MailHint hint={m.hint} onReveal={() => onHint(m.id)} onManual={onManual} />}
              {onAddTodo && (
                <p className="mail-todo">
                  <AddTodoButton onAdd={() => onAddTodo(tr.text(m.subject), { kind: "mail", id: m.id })} />
                </p>
              )}
            </article>
          ))
        ) : (
          <p className="mail-empty">{tr("mailApp.select")}</p>
        )}
      </div>
    </div>
  );
}
