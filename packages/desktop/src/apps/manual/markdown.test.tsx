import "../../test/dom.ts";
import { afterEach, expect, test } from "bun:test";
import { pages } from "@bgp-tycoon/manual";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Markdown, parseMarkdown } from "./markdown.tsx";

afterEach(cleanup);

const SRC = `Intro line one
continues here.

## A *heading*

- item **one**
  - nested \`code\`
  - nested two
    continued
- item two

1. first
2. second

|Rule|Fires|
|---|---|
|a|[link](other.md#x)|

\`\`\`bird
protocol device {}
\`\`\`
`;

test("parseMarkdown: paragraphs, headings, nested lists, tables, code", () => {
  expect(parseMarkdown(SRC)).toEqual([
    { kind: "para", text: "Intro line one continues here." },
    { kind: "heading", depth: 2, text: "A *heading*", id: "a-heading" },
    {
      kind: "list",
      ordered: false,
      items: [
        { text: "item **one**", children: { kind: "list", ordered: false, items: [{ text: "nested `code`", children: null }, { text: "nested two continued", children: null }] } },
        { text: "item two", children: null },
      ],
    },
    { kind: "list", ordered: true, items: [{ text: "first", children: null }, { text: "second", children: null }] },
    { kind: "table", head: ["Rule", "Fires"], rows: [["a", "[link](other.md#x)"]] },
    { kind: "code", lang: "bird", text: "protocol device {}" },
  ]);
});

test("Markdown renders inline markup; internal links call onLink, external links open a new tab", () => {
  const links: string[] = [];
  const { container } = render(<Markdown source={`${SRC}\nSee [site](https://example.com) and [here](#a-heading).\n`} onLink={(h) => links.push(h)} />);
  expect(container.querySelector("h2")!.getAttribute("data-anchor")).toBe("a-heading");
  expect(container.querySelector("h2 em")!.textContent).toBe("heading");
  expect(container.querySelector("ul > li > strong")!.textContent).toBe("one");
  expect(container.querySelector("ul ul code")!.textContent).toBe("code");
  expect([...container.querySelectorAll("ol li")].map((li) => li.textContent)).toEqual(["first", "second"]);
  expect([...container.querySelectorAll("th")].map((th) => th.textContent)).toEqual(["Rule", "Fires"]);
  expect(container.querySelector("pre.lang-bird")!.textContent).toBe("protocol device {}");
  const ext = container.querySelector<HTMLAnchorElement>('a[href="https://example.com"]')!;
  expect(ext.target).toBe("_blank");
  fireEvent.click(container.querySelector('a[href="other.md#x"]')!);
  fireEvent.click(container.querySelector('a[href="#a-heading"]')!);
  expect(links).toEqual(["other.md#x", "#a-heading"]);
});

test("every manual page renders, and every heading gets its anchor", () => {
  for (const p of pages) {
    const { container, unmount } = render(<Markdown source={p.body} onLink={() => {}} />);
    const anchors = [...container.querySelectorAll("[data-anchor]")].map((h) => h.getAttribute("data-anchor"));
    expect(anchors).toEqual(p.headings.map((h) => h.id));
    expect(container.querySelectorAll("pre").length).toBe(p.code.length);
    unmount();
  }
});
