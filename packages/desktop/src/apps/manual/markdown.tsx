/** The small Markdown subset the manual uses: headings, paragraphs, nested lists, tables, code blocks, inline code, emphasis and links. */
import { headingId } from "@bgp-tycoon/manual";
import type { MouseEvent, ReactNode } from "react";

export interface ListItem {
  text: string;
  children: ListBlock | null;
}
export interface ListBlock {
  kind: "list";
  ordered: boolean;
  items: ListItem[];
}
export type Block =
  | { kind: "heading"; depth: number; text: string; id: string }
  | { kind: "para"; text: string }
  | ListBlock
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "code"; lang: string; text: string };

const LIST_ITEM = /^( *)([-*]|\d+\.) +(.*)$/;
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** Parses Markdown into blocks. List nesting follows indentation; indented lines continue the item above. */
export function parseMarkdown(src: string): Block[] {
  const lines = src.split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const lang = line.slice(3).trim().split(/\s+/)[0] ?? "";
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) body.push(lines[i]!);
      i++;
      out.push({ kind: "code", lang, text: body.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ kind: "heading", depth: h[1]!.length, text: h[2]!.trim(), id: headingId(h[2]!) });
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      for (; i < lines.length && lines[i]!.startsWith("|"); i++) if (!/^\|[\s|:-]+\|$/.test(lines[i]!.trim())) rows.push(cells(lines[i]!));
      out.push({ kind: "table", head: rows[0] ?? [], rows: rows.slice(1) });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const start = i;
      while (i < lines.length && lines[i]!.trim() !== "" && (LIST_ITEM.test(lines[i]!) || /^ +\S/.test(lines[i]!))) i++;
      out.push(parseList(lines.slice(start, i)));
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i]!.trim() !== "" && !/^(```|#{1,6}\s|\|)/.test(lines[i]!) && !LIST_ITEM.test(lines[i]!); i++) para.push(lines[i]!.trim());
    out.push({ kind: "para", text: para.join(" ") });
  }
  return out;
}

function parseList(lines: string[]): ListBlock {
  const root: ListBlock = { kind: "list", ordered: /^\s*\d/.test(lines[0]!), items: [] };
  /** Open lists by indentation, outermost first. */
  const stack: { indent: number; list: ListBlock }[] = [{ indent: (LIST_ITEM.exec(lines[0]!)?.[1] ?? "").length, list: root }];
  for (const line of lines) {
    const m = LIST_ITEM.exec(line);
    if (!m) {
      const last = stack.at(-1)!.list.items.at(-1);
      if (last) last.text += ` ${line.trim()}`;
      continue;
    }
    const indent = m[1]!.length;
    while (stack.length > 1 && indent < stack.at(-1)!.indent) stack.pop();
    const top = stack.at(-1)!;
    if (indent > top.indent) {
      const parent = top.list.items.at(-1);
      if (parent) {
        parent.children ??= { kind: "list", ordered: /\d/.test(m[2]!), items: [] };
        stack.push({ indent, list: parent.children });
      }
    }
    stack.at(-1)!.list.items.push({ text: m[3]!, children: null });
  }
  return root;
}

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g;

/** True for links with a scheme (opened outside the game). */
export const isExternal = (href: string) => /^[a-z]+:/i.test(href);

export function Inline({ text, onLink }: { text: string; onLink: (href: string) => void }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = m.index;
    if (m[1] !== undefined) out.push(<code key={key}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<strong key={key}><Inline text={m[2]} onLink={onLink} /></strong>);
    else if (m[3] !== undefined) {
      const href = m[4]!;
      const click = (e: MouseEvent) => {
        e.preventDefault();
        onLink(href);
      };
      out.push(
        isExternal(href) ? (
          <a key={key} href={href} target="_blank" rel="noreferrer">
            <Inline text={m[3]} onLink={onLink} />
          </a>
        ) : (
          <a key={key} href={href} onClick={click}>
            <Inline text={m[3]} onLink={onLink} />
          </a>
        ),
      );
    } else out.push(<em key={key}>{m[5]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function List({ list, onLink }: { list: ListBlock; onLink: (href: string) => void }) {
  const items = list.items.map((it, i) => (
    <li key={i}>
      <Inline text={it.text} onLink={onLink} />
      {it.children && <List list={it.children} onLink={onLink} />}
    </li>
  ));
  return list.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
}

/** Renders Markdown; internal links call `onLink`, external ones open in a new tab. Headings carry `data-anchor`. */
export function Markdown({ source, onLink }: { source: string; onLink: (href: string) => void }) {
  return (
    <>
      {parseMarkdown(source).map((b, i) => {
        switch (b.kind) {
          case "heading": {
            // The page title is the only h1.
            const H = `h${Math.max(2, b.depth)}` as "h2";
            return (
              <H key={i} data-anchor={b.id}>
                <Inline text={b.text} onLink={onLink} />
              </H>
            );
          }
          case "para":
            return (
              <p key={i}>
                <Inline text={b.text} onLink={onLink} />
              </p>
            );
          case "list":
            return <List key={i} list={b} onLink={onLink} />;
          case "table":
            return (
              <table key={i}>
                <thead>
                  <tr>
                    {b.head.map((c, j) => (
                      <th key={j}>
                        <Inline text={c} onLink={onLink} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={j}>
                      {r.map((c, k) => (
                        <td key={k}>
                          <Inline text={c} onLink={onLink} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case "code":
            return (
              <pre key={i} className={b.lang ? `lang-${b.lang}` : undefined}>
                <code>{b.text}</code>
              </pre>
            );
        }
      })}
    </>
  );
}
