/** Shared inline styles for the Policy, Looking glass and Traceroute panels (palette variables only). */
export const S = {
  // No padding of its own: .tab-body already pads.
  panel: { display: "flex", flexDirection: "column", gap: "8px", color: "var(--c-text)" },
  row: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "12px" },
  th: { textAlign: "left", verticalAlign: "bottom", color: "var(--c-grey)", padding: "2px 3px" },
  td: { padding: "2px 3px", whiteSpace: "nowrap" },
  /** A cell allowed to wrap, e.g. an AS path. */
  tdWrap: { padding: "2px 3px" },
  // Colours and borders come from the game-wide control styles in styles.css.
  input: { width: "48px" },
  muted: { color: "var(--c-grey)" },
  mono: { fontFamily: "monospace", whiteSpace: "pre", margin: 0, color: "var(--c-green)" },
};
