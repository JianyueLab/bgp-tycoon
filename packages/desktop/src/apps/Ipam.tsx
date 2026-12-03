import type { MessageKey } from "@bgp-tycoon/i18n";
import { useState, type FormEvent } from "react";
import type { Client, IpamEntry, IpamInput, IpamIssue, IpamPurpose, IpamStatus } from "../rpc.ts";
import { errorText, useLoad } from "./useLoad.ts";
import { useT, type Translator } from "../i18n.tsx";

type IpamClient = Pick<Client, "ipamView" | "ipamSave" | "ipamRemove" | "ipamImport">;

/** The game's purposes and statuses, in menu order (the desktop does not load the game's code on the main thread). */
const PURPOSES: readonly IpamPurpose[] = ["allocation", "loopback", "link", "customer", "ix", "other"];
const STATUSES: readonly IpamStatus[] = ["allocated", "assigned", "reserved", "free"];

const NEW: IpamInput = { prefix: "", purpose: "link", assignedTo: "", status: "assigned" };

/** One finding of the consistency check as a sentence. */
export const issueText = (t: Translator, i: IpamIssue): string =>
  t(`ipam.issue.${i.kind}` as MessageKey, { prefix: i.prefix, where: i.where, n: i.where.length });

function EntryForm({ initial, onSave, onCancel }: { initial: IpamInput; onSave: (e: IpamInput) => void; onCancel: () => void }) {
  const t = useT();
  const [e, setE] = useState(initial);
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    onSave(e);
  };
  const label = initial.id ? t("ipam.formEdit", { prefix: initial.prefix }) : t("ipam.formAdd");
  return (
    <form className="ipam-form" aria-label={label} onSubmit={submit}>
      <fieldset>
        <legend>{label}</legend>
        <label>
          {t("ipam.prefix")}
          <input value={e.prefix} onChange={(x) => setE({ ...e, prefix: x.target.value })} placeholder="45.140.0.0/24" spellCheck={false} autoFocus required />
        </label>
        <label>
          {t("ipam.purpose")}
          <select value={e.purpose} onChange={(x) => setE({ ...e, purpose: x.target.value as IpamInput["purpose"] })}>
            {PURPOSES.map((p) => (
              <option key={p} value={p}>
                {t("ipam.purposeValue", { purpose: p })}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("ipam.assignedTo")}
          <input value={e.assignedTo} maxLength={80} onChange={(x) => setE({ ...e, assignedTo: x.target.value })} />
        </label>
        <label>
          {t("ipam.status")}
          <select value={e.status} onChange={(x) => setE({ ...e, status: x.target.value as IpamInput["status"] })}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t("ipam.statusValue", { status: s })}
              </option>
            ))}
          </select>
        </label>
        <span className="actions">
          <button type="submit">{t("ipam.save")}</button>
          <button type="button" onClick={onCancel}>
            {t("ipam.cancel")}
          </button>
        </span>
      </fieldset>
    </form>
  );
}

/** IPAM app: the player's prefix records, an import of what the network uses, and the consistency check. */
export function Ipam({ client, view }: { client: IpamClient; view: { day: number } | null }) {
  const t = useT();
  const { data, error, reload } = useLoad(() => client.ipamView(), view);
  /** The entry in the form: a new one (no id), one being edited, or none. */
  const [editing, setEditing] = useState<IpamInput | null>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const run = async (action: () => Promise<string | null>) => {
    try {
      const text = await action();
      setStatus(text === null ? null : { text, error: false });
    } catch (e) {
      setStatus({ text: errorText(t, e), error: true });
    }
    reload();
  };
  const save = (e: IpamInput) =>
    void run(async () => {
      await client.ipamSave(e);
      setEditing(null);
      return null;
    });
  const remove = (e: IpamEntry) =>
    void run(async () => {
      await client.ipamRemove(e.id);
      if (editing?.id === e.id) setEditing(null);
      return null;
    });
  const importNow = () => void run(async () => t("ipam.imported", { n: await client.ipamImport() }));

  const issues = data?.issues ?? [];
  const problemsOf = (id: string) => issues.filter((i) => i.entries.includes(id));
  return (
    <div className="ipam app-col">
      <div className="app-toolbar">
        <button type="button" onClick={importNow} title={t("ipam.importTitle")}>
          {t("ipam.import")}
        </button>
        <button type="button" onClick={() => setEditing({ ...NEW })} disabled={editing !== null && !editing.id}>
          {t("ipam.add")}
        </button>
        <span className="app-spacer" />
        {data && <span className={issues.length ? "ipam-count bad" : "ipam-count"}>{t("ipam.issueCount", { n: issues.length })}</span>}
      </div>
      <div className="app-scroll">
        {editing && <EntryForm key={editing.id ?? "new"} initial={editing} onSave={save} onCancel={() => setEditing(null)} />}
        {data &&
          (data.entries.length === 0 ? (
            <p className="muted">{t("ipam.empty")}</p>
          ) : (
            <table className="grid ipam-table" aria-label={t("ipam.table")}>
              <thead>
                <tr>
                  <th>{t("ipam.prefix")}</th>
                  <th>{t("ipam.purpose")}</th>
                  <th>{t("ipam.assignedTo")}</th>
                  <th>{t("ipam.status")}</th>
                  <th>{t("ipam.problems")}</th>
                  <th>{t("ipam.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((e) => {
                  const problems = problemsOf(e.id);
                  return (
                    <tr key={e.id} className={problems.length ? "ipam-problem" : undefined}>
                      <td className="mono">{e.prefix}</td>
                      <td>{t("ipam.purposeValue", { purpose: e.purpose })}</td>
                      <td className="ipam-assigned">{e.assignedTo}</td>
                      <td>{t("ipam.statusValue", { status: e.status })}</td>
                      <td title={problems.map((i) => issueText(t, i)).join("\n")}>{problems.length ? `⚠ ${problems.length}` : ""}</td>
                      <td className="ipam-actions">
                        <button type="button" aria-label={t("ipam.formEdit", { prefix: e.prefix })} onClick={() => setEditing({ id: e.id, prefix: e.prefix, purpose: e.purpose, assignedTo: e.assignedTo, status: e.status })}>
                          {t("ipam.edit")}
                        </button>
                        <button type="button" onClick={() => remove(e)}>
                          {t("ipam.delete")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ))}
        {data && (
          <section className="ipam-issues" aria-label={t("ipam.check")}>
            <h4>{t("ipam.check")}</h4>
            {issues.length === 0 ? (
              <p className="muted">{t("ipam.noIssues")}</p>
            ) : (
              <ul>
                {issues.map((i, n) => (
                  <li key={n} className={`ipam-issue ${i.kind}`}>
                    {issueText(t, i)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {(status ?? error) && (
        <p className={`app-status${status?.error || (!status && error) ? " error" : ""}`} role="status">
          {status?.text ?? error}
        </p>
      )}
    </div>
  );
}
