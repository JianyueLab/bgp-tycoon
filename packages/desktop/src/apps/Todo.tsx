import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Client, Todo as TodoItem, TodoLink } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT } from "../i18n.tsx";

type TodoClient = Pick<Client, "todoView" | "todoAdd" | "todoSet" | "todoMove" | "todoRemove">;

function LinkButton({ link, onOpen }: { link: TodoLink; onOpen: (link: TodoLink) => void }) {
  const t = useT();
  return (
    <button type="button" className="link" onClick={() => onOpen(link)}>
      {t("todoApp.open", { kind: link.kind })}
    </button>
  );
}

/** "Add to todo" in Mail, Tickets and Monitor: adds a todo that links back to the message, ticket or alert. */
export function AddTodoButton({ onAdd }: { onAdd: () => Promise<unknown> }) {
  const t = useT();
  const [added, setAdded] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const add = async () => {
    try {
      await onAdd();
      setAdded(true);
      setFailure(null);
    } catch (e) {
      setFailure(e);
    }
  };
  return (
    <>
      <button type="button" className="add-todo" disabled={added} onClick={() => void add()}>
        {t(added ? "todo.added" : "todo.add")}
      </button>
      {failure !== null && (
        <span className="error" role="status">
          {errorText(t, failure)}
        </span>
      )}
    </>
  );
}

/** One of the player's todos: check box, text (editable), its link, and Delete. */
function Row({
  todo,
  index,
  onAct,
  onOpen,
  onDragStart,
  onDragEnd,
  onDrop,
  onKey,
}: {
  todo: TodoItem;
  index: number;
  onAct: (f: (c: TodoClient) => Promise<unknown>) => Promise<boolean>;
  onOpen: (link: TodoLink) => void;
  onDragStart: () => void;
  /** The drag finished, dropped or cancelled. */
  onDragEnd: () => void;
  onDrop: () => void;
  onKey: (e: KeyboardEvent<HTMLLIElement>) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const save = async () => {
    if (draft !== null && (await onAct((c) => c.todoSet(todo.id, { text: draft })))) setDraft(null);
  };
  return (
    <li
      className={`todo-item${todo.done ? " done" : ""}${over ? " drop" : ""}`}
      data-todo={todo.id}
      tabIndex={0}
      aria-posinset={index + 1}
      draggable={draft === null}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", todo.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop();
      }}
      onKeyDown={(e) => e.target === e.currentTarget && onKey(e)}
    >
      <span className="todo-grip" aria-hidden="true">
        ⋮⋮
      </span>
      <input type="checkbox" checked={todo.done} aria-label={todo.text} onChange={(e) => void onAct((c) => c.todoSet(todo.id, { done: e.target.checked }))} />
      {draft === null ? (
        <span className="todo-text" onDoubleClick={() => setDraft(todo.text)}>
          {todo.text}
        </span>
      ) : (
        <span className="todo-edit">
          <input
            autoFocus
            aria-label={t("todoApp.textLabel")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setDraft(null);
            }}
          />
          <button type="button" onClick={() => void save()}>
            {t("todoApp.save")}
          </button>
          <button type="button" onClick={() => setDraft(null)}>
            {t("todoApp.cancel")}
          </button>
        </span>
      )}
      {todo.link && <LinkButton link={todo.link} onOpen={onOpen} />}
      <span className="todo-day muted">{t("todoApp.written", { day: todo.day })}</span>
      {draft === null && (
        <button type="button" onClick={() => setDraft(todo.text)}>
          {t("todoApp.edit")}
        </button>
      )}
      <button type="button" aria-label={t("todoApp.deleteLabel", { text: todo.text })} onClick={() => void onAct((c) => c.todoRemove(todo.id))}>
        {t("todoApp.delete")}
      </button>
    </li>
  );
}

/**
 * Todo app: the player's own todos (add, check, edit, drag or Alt+arrow to reorder, delete) and the system todos the
 * game derives from its state, which cannot be deleted and go away when the work is done.
 */
export function Todo({ client, view, onOpen }: { client: TodoClient; view: unknown; onOpen: (link: TodoLink) => void }) {
  const t = useT();
  const { data, error, reload } = useLoad(() => client.todoView(), view);
  const [text, setText] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  /** Row to focus once the list has reloaded after a keyboard move. */
  const refocus = useRef<string | null>(null);

  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    list.current?.querySelector<HTMLElement>(`[data-todo="${id}"]`)?.focus();
  }, [data]);

  const act = async (f: (c: TodoClient) => Promise<unknown>): Promise<boolean> => {
    try {
      await f(client);
      setFailure(null);
      return true;
    } catch (e) {
      setFailure(errorText(t, e));
      return false;
    } finally {
      reload();
    }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await act((c) => c.todoAdd(text, null))) setText("");
  };
  const move = (id: string, index: number) => {
    setStatus(t("todoApp.moved", { n: index + 1 }));
    void act((c) => c.todoMove(id, index));
  };

  const mine = data?.mine ?? [];
  const system = data?.system ?? [];
  const open = mine.filter((x) => !x.done).length + system.length;

  return (
    <div className="todo app-col">
      <form className="app-toolbar" onSubmit={(e) => void add(e)}>
        <input className="todo-new" aria-label={t("todoApp.new")} placeholder={t("todoApp.new")} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} />
        <button type="submit">{t("todoApp.add")}</button>
        <span className="app-spacer" />
        {data && <span>{t("todoApp.header", { n: open })}</span>}
      </form>
      {(error ?? failure) && (
        <p className="app-status error" role="status">
          {error ?? failure}
        </p>
      )}
      <div className="app-scroll">
        <h3>{t("todoApp.mine")}</h3>
        {data && mine.length === 0 && <p className="muted">{t("todoApp.none")}</p>}
        {mine.length > 0 && (
          <>
            <ol className="todo-list" aria-label={t("todoApp.mine")} ref={list}>
              {mine.map((x, i) => (
                <Row
                  key={x.id}
                  todo={x}
                  index={i}
                  onAct={act}
                  onOpen={onOpen}
                  onDragStart={() => (dragged.current = x.id)}
                  // A cancelled drag (Escape, or dropped outside the list) must not leave its todo to a later drop.
                  onDragEnd={() => (dragged.current = null)}
                  onDrop={() => {
                    const id = dragged.current;
                    dragged.current = null;
                    if (id && id !== x.id) move(id, i);
                  }}
                  onKey={(e) => {
                    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                    e.preventDefault();
                    const to = i + (e.key === "ArrowUp" ? -1 : 1);
                    if (to < 0 || to >= mine.length) return;
                    refocus.current = x.id;
                    move(x.id, to);
                  }}
                />
              ))}
            </ol>
            <p className="muted">{t("todoApp.reorder")}</p>
          </>
        )}
        <h3>{t("todoApp.system")}</h3>
        {data && system.length === 0 && <p className="muted">{t("todoApp.systemNone")}</p>}
        {system.length > 0 && (
          <ul className="todo-list" aria-label={t("todoApp.system")}>
            {system.map((x) => (
              <li key={x.id} className={`todo-item system ${x.kind}`} data-todo={x.id}>
                <span className="todo-grip" aria-hidden="true">
                  •
                </span>
                <span className="todo-text">{t.text(x.text)}</span>
                {x.link && <LinkButton link={x.link} onOpen={onOpen} />}
                {x.due !== null && <span className="todo-day muted">{t("todoApp.due", { day: x.due })}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
