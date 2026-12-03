/** Viewport rectangle of the entry a submenu hangs from. */
export type Anchor = { top: number; left: number; right: number };

export type SubPlacement = {
  /** Offset of the submenu's top from the anchor's top, in px. */
  top: number;
  /** Offset of the submenu's left from the anchor's left, in px. */
  left: number;
  /** Entries per column; equals `count` when the menu fits in one column. */
  rows: number;
  columns: number;
};

/** The submenu laps over its parent by this much, as in Win95. */
const OVERLAP = 2;
/** The submenu's frame sits this far above its entry, so the first item lines up with the entry. */
const LIFT = 3;

/**
 * Places a submenu the way Win95 does: beside its entry, shifted up until its bottom meets the area's bottom,
 * split into columns when even that cannot fit it, and flipped to the left of the menu when it would run past
 * the right edge.
 *
 * `height`/`width` are the single-column size, `pad` the frame's vertical padding, `item` one entry's height,
 * `bottom`/`right` the usable area (the top of the taskbar, the screen's right edge).
 */
export function placeSubmenu(
  anchor: Anchor,
  size: { width: number; height: number; pad: number; item: number; count: number },
  area: { right: number; bottom: number },
): SubPlacement {
  const fit = Math.max(1, Math.floor((area.bottom - size.pad) / size.item));
  const columns = Math.max(1, Math.ceil(size.count / fit));
  const rows = Math.ceil(size.count / columns);
  const height = columns === 1 ? size.height : rows * size.item + size.pad;
  const colWidth = size.width;
  const width = columns === 1 ? size.width : columns * colWidth;

  let top = anchor.top - LIFT;
  if (top + height > area.bottom) top = area.bottom - height;
  if (top < 0) top = 0;

  const anchorWidth = anchor.right - anchor.left;
  let left = anchorWidth - OVERLAP;
  if (anchor.left + left + width > area.right) left = OVERLAP - width;
  if (anchor.left + left < 0) left = -anchor.left;

  return { top: top - anchor.top, left, rows, columns };
}
