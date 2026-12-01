/** The only colours the game draws with. Dark background, green and amber accents. */
export const PALETTE = {
  black: "#0b0e14",
  night: "#121822",
  deepWater: "#14233a",
  water: "#1b3352",
  shallow: "#25486b",
  sand: "#6b6a4a",
  grass: "#2a4a2e",
  grassDark: "#1f3a24",
  hill: "#3d5236",
  rock: "#5a5a52",
  snow: "#a8b0a4",
  greyDark: "#2c3440",
  grey: "#5c6878",
  text: "#c8d0c0",
  white: "#eef2e6",
  greenDark: "#1e6b3a",
  green: "#3ee07a",
  amberDark: "#8a5a12",
  amber: "#ffb84a",
  redDark: "#7a1e24",
  red: "#ff4a4a",
  cyan: "#5ad8e6",
} as const;

export type PaletteColour = (typeof PALETTE)[keyof typeof PALETTE];

export const PALETTE_COLOURS: readonly PaletteColour[] = Object.values(PALETTE);
