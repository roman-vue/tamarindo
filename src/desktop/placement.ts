export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

const GAP = 8;
const MARGIN = 8;

export type BubbleSide = "above" | "below";

/** Keeps his feet where they are, but never out of the area. */
export function placeCompanion(current: Rect, size: number, area: Rect): Rect {
  const x = current.x + Math.round((current.width - size) / 2);
  const y = current.y + current.height - size;
  return keepInside({ x, y, width: size, height: size }, area, 0);
}

/**
 * Next to Tamarindo, on the side with more room, and always inside the area.
 * The area is the part of its screen that the desktop bars leave free.
 */
export function placePanel(anchor: Rect, size: Size, area: Rect): Rect {
  const width = Math.min(size.width, area.width - 2 * MARGIN);
  const height = Math.min(size.height, area.height - 2 * MARGIN);
  const roomLeft = anchor.x - area.x;
  const roomRight = area.x + area.width - (anchor.x + anchor.width);
  const x = roomLeft >= roomRight ? anchor.x - GAP - width : anchor.x + anchor.width + GAP;
  const y = anchor.y + anchor.height - height;
  return keepInside({ x, y, width, height }, area);
}

/** Above Tamarindo if it fits. Avoids the panel when there is another place. */
export function placeBubble(
  anchor: Rect,
  size: Size,
  area: Rect,
  avoid?: Rect,
): Rect & { side: BubbleSide } {
  const columns = [
    anchor.x + Math.round((anchor.width - size.width) / 2),
    anchor.x,
    anchor.x + anchor.width - size.width,
  ];
  const rows = [
    { side: "above", y: anchor.y - size.height },
    { side: "below", y: anchor.y + anchor.height },
  ] as const;
  const places = rows.flatMap(({ side, y }) => columns.map((x) => ({ ...size, x, y, side })));

  const fitting = places.filter((place) => isInside(place, area));
  const free = fitting.find((place) => !avoid || !overlaps(place, avoid));
  const best = free ?? fitting[0];
  if (best) return best;

  const side = anchor.y - size.height >= area.y ? "above" : "below";
  const y = side === "above" ? rows[0].y : rows[1].y;
  return { ...keepInside({ ...size, x: columns[0]!, y }, area, 0), side };
}

function keepInside(rect: Rect, area: Rect, margin = MARGIN): Rect {
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  return {
    ...rect,
    x: clamp(rect.x, area.x + margin, area.x + area.width - margin - rect.width),
    y: clamp(rect.y, area.y + margin, area.y + area.height - margin - rect.height),
  };
}

function isInside(rect: Rect, area: Rect): boolean {
  return (
    rect.x >= area.x &&
    rect.y >= area.y &&
    rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height
  );
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}
