import { useState } from "react";
import type { MailView } from "../rpc.ts";

export interface Thread {
  id: string;
  /** Subject of the first message. */
  subject: string;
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

/** Mail app: thread list above, the selected thread below; opening a thread marks it read. */
export function Mail({ mail, onRead }: { mail: readonly MailView[]; onRead: (id: string) => void }) {
  const list = threads(mail);
  const [selected, setSelected] = useState<string | null>(null);
  const thread = list.find((t) => t.id === selected) ?? null;
  const unread = mail.filter((m) => !m.read).length;

  const open = (t: Thread) => {
    setSelected(t.id);
    for (const m of t.messages) if (!m.read) onRead(m.id);
  };

  return (
    <div className="mail">
      <div className="mail-header">
        Inbox — {list.length} {list.length === 1 ? "thread" : "threads"}, {unread} unread
      </div>
      <ul className="mail-list" role="listbox" aria-label="Threads">
        {list.length === 0 && <li className="mail-empty">No mail.</li>}
        {list.map((t) => (
          <li key={t.id} role="option" aria-selected={t.id === selected} className={`mail-row${t.unread ? " unread" : ""}${t.id === selected ? " selected" : ""}`} onClick={() => open(t)} onKeyDown={(e) => e.key === "Enter" && open(t)} tabIndex={0}>
            <span className="mail-from">{t.messages.at(-1)!.from.replace(/\s*<[^>]*>$/, "")}</span>
            <span className="mail-subject">
              {t.subject}
              {t.messages.length > 1 && <span className="mail-count"> ({t.messages.length})</span>}
            </span>
            <span className="mail-day">Day {t.day}</span>
          </li>
        ))}
      </ul>
      <div className="mail-thread" aria-label="Thread">
        {thread ? (
          thread.messages.map((m) => (
            <article key={m.id} className="mail-message">
              <header>
                <div className="mail-message-subject">{m.subject}</div>
                <div>From: {m.from}</div>
                <div>To: {m.to}</div>
                <div>Day {m.day}</div>
              </header>
              <pre>{m.body}</pre>
            </article>
          ))
        ) : (
          <p className="mail-empty">Select a thread to read it.</p>
        )}
      </div>
    </div>
  );
}
