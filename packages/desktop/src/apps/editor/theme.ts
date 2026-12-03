import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** The Terminal's phosphor green on black (`THEME` in Terminal.tsx), so `vi` looks like part of the tab. */
const FG = "#33ff33";
const DIM = "#1f9f1f";
const SELECTION = "#336633";
const ACTIVE = "#0b200b";

const chrome = EditorView.theme(
  {
    "&": { color: FG, backgroundColor: "#000", height: "100%" },
    ".cm-content": { caretColor: FG },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: FG },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: SELECTION,
    },
    ".cm-gutters": { backgroundColor: "#000", color: DIM, border: "none" },
    ".cm-activeLine": { backgroundColor: ACTIVE },
    ".cm-activeLineGutter": { backgroundColor: ACTIVE, color: FG },
    ".cm-selectionMatch": { backgroundColor: "#1f3f1f" },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: SELECTION, outline: "none" },
    // Vim's block cursor; `.cm-editor` outweighs vim's own highest-precedence pink cursor rules.
    "&.cm-editor .cm-fat-cursor": { background: FG, color: "#000" },
    "&.cm-editor:not(.cm-focused) .cm-fat-cursor": { background: "none", outline: `solid 1px ${FG}` },
    ".cm-panels": { backgroundColor: "#000", color: FG },
    ".cm-panels.cm-panels-bottom": { borderTop: `1px solid ${DIM}` },
    ".cm-tooltip": { backgroundColor: "#000", color: FG, border: `1px solid ${DIM}` },
    ".cm-foldPlaceholder": { backgroundColor: "#000", color: FG, border: `1px solid ${DIM}` },
  },
  { dark: true },
);

/** Token colours on black, in the spirit of vim's default dark scheme; each token class gets its own colour. */
const colours = HighlightStyle.define([
  { tag: tags.keyword, color: "#ffff55", fontWeight: "bold" },
  { tag: tags.comment, color: "#7f9fff" },
  { tag: tags.string, color: "#ff87ff" },
  { tag: tags.atom, color: "#ffaf5f" },
  { tag: tags.number, color: "#ff8787" },
  { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: "#5fffff" },
  { tag: tags.typeName, color: "#d7d7ff" },
  { tag: tags.heading, color: "#ffffff", fontWeight: "bold" },
  { tag: tags.invalid, color: "#ff5555" },
]);

/** Editor look inside a terminal tab: colours and token highlighting. */
export const viTheme = [chrome, syntaxHighlighting(colours)];
