/** Shared inline styles for the Policy, Looking glass and Traceroute panels (palette variables only). */
export const S = {
  panel: { display: "flex", flexDirection: "column", gap: "8px", padding: "8px", color: "var(--c-text)" },
  row: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "12px" },
  th: { textAlign: "left", color: "var(--c-grey)", padding: "2px 4px" },
  td: { padding: "2px 4px" },
  input: {
    width: "56px",
    color: "var(--c-text)",
    background: "var(--c-black)",
    border: "2px solid var(--c-grey)",
    font: "inherit",
  },
  control: { color: "var(--c-text)", background: "var(--c-black)", border: "2px solid var(--c-grey)", font: "inherit" },
  muted: { color: "var(--c-grey)" },
  error: { color: "var(--c-red)" },
  mono: { fontFamily: "monospace", whiteSpace: "pre", margin: 0, color: "var(--c-green)" },
};
