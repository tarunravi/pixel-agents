/**
 * Generate a pixel-agents office layout from the campus rooms: every Grok bot room and
 * every T3 machine is its own walled room with one workstation (desk, PC, bench) per
 * character, grouped into a GROK BOTS district and a T3 CODE district. Tall screens
 * stack the districts, wide ones put them side by side.
 */
import type { ColorValue } from '../components/ui/types.js';
import type { OfficeLayout, PlacedFurniture, TileType as TileTypeVal } from '../office/types.js';
import { TileType } from '../office/types.js';
import type { RoomSpec } from './types.js';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedRoom {
  spec: RoomSpec;
  /** Whole footprint in tiles: label row + wall row + floor. */
  rect: Rect;
  /** The 2-tile band (wall overhang + wall) the room's label sits on. */
  label: Rect;
  /** Walkable interior tiles, for this room's characters only. */
  floor: Array<{ col: number; row: number }>;
  /** Seat uid per shown member, by charId. */
  seats: Map<number, string>;
}

export interface District {
  kind: 'grok' | 't3';
  title: Rect;
  rooms: PlacedRoom[];
}

export interface CampusPlan {
  layout: OfficeLayout;
  cols: number;
  rows: number;
  districts: District[];
}

const UNIT = 4; // a workstation is 3 tiles wide/tall plus a 1-tile aisle
const GAP = 1;
const MARGIN = 1;
const TITLE_ROWS = 2;

const FLOOR: Record<'grok' | 't3', TileTypeVal> = { grok: TileType.FLOOR_7, t3: TileType.FLOOR_1 };
const FLOOR_COLOR: Record<'grok' | 't3', ColorValue> = {
  grok: { h: 18, s: 46, b: -38, c: -84 },
  t3: { h: 178, s: 42, b: -30, c: -70 },
};
const WALL_COLOR: Record<'grok' | 't3', ColorValue> = {
  grok: { h: 300, s: 22, b: -100, c: -55 },
  t3: { h: 195, s: 32, b: -100, c: -55 },
};

function roomCols(spec: RoomSpec, maxCols: number): number {
  return Math.max(1, Math.min(Math.max(spec.shown.length, 1), maxCols));
}

function roomSize(spec: RoomSpec, maxCols: number): { w: number; h: number; cols: number } {
  const units = Math.max(spec.shown.length, 1);
  const cols = roomCols(spec, maxCols);
  const rows = Math.ceil(units / cols);
  const innerW = 1 + cols * UNIT;
  const innerH = 1 + rows * UNIT;
  return { w: innerW + 2, h: innerH + 2, cols };
}

interface Packed {
  w: number;
  h: number;
  items: Array<{ spec: RoomSpec; x: number; y: number; w: number; h: number; cols: number }>;
}

/** Shelf-pack rooms into `maxW` tiles; rooms wider than that still get their own shelf. */
function pack(specs: RoomSpec[], maxW: number, maxCols: number): Packed {
  const items: Packed['items'] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let w = 0;
  for (const spec of specs) {
    const size = roomSize(spec, maxCols);
    if (x > 0 && x + size.w > maxW) {
      y += rowH + GAP;
      x = 0;
      rowH = 0;
    }
    items.push({ spec, x, y, ...size });
    x += size.w + GAP;
    rowH = Math.max(rowH, size.h);
    w = Math.max(w, x - GAP);
  }
  return { w, h: y + rowH, items };
}

/** Widest per-room column count (3, 2, 1) whose widest room fits `avail`. */
function fitCols(specs: RoomSpec[], avail: number): number {
  for (const c of [3, 2, 1]) {
    if (specs.every((s) => roomSize(s, c).w <= avail)) return c;
  }
  return 1;
}

function block(specs: RoomSpec[], maxW: number, cols?: number): Packed & { cols: number } {
  const c = Math.min(cols ?? 3, fitCols(specs, maxW));
  return { ...pack(specs, maxW, c), cols: c };
}

/**
 * The plan for a viewport `tilesW` × `tilesH` tiles. `tall` stacks Grok over T3, otherwise
 * they sit side by side, with the split that keeps the office shortest.
 */
export function planCampus(
  grokIn: RoomSpec[],
  t3: RoomSpec[],
  tilesW: number,
  tilesH: number,
  tall: boolean,
): CampusPlan {
  // Bigger rooms first so the single-desk rooms fill the shelves after them.
  const grok = [...grokIn].sort((a, b) => b.shown.length - a.shown.length);
  // Tight screens (phones) use the full width; a margin row stays top and bottom.
  const mx = tilesW < 30 ? 0 : MARGIN;
  const avail = Math.max(7, tilesW - mx * 2);
  type Arr = { g: Packed; t: Packed; gx: number; gy: number; tx: number; ty: number; W: number; H: number };
  let best: Arr | null = null;

  const score = (a: Arr) => Math.max((a.W + mx * 2) / tilesW, (a.H + MARGIN * 2) / tilesH);
  const better = (a: Arr, b: Arr | null) => !b || score(a) < score(b) - 1e-9;

  const stacked = (): Arr => {
    let out: Arr | null = null;
    for (const gc of [3, 2]) {
      for (const tc of [3, 2]) {
        const g = block(grok, avail, gc);
        const t = block(t3, avail, tc);
        const ty = TITLE_ROWS + g.h + GAP * 2;
        const cand: Arr = {
          g,
          t,
          gx: 0,
          gy: TITLE_ROWS,
          tx: 0,
          ty: ty + TITLE_ROWS,
          W: Math.max(g.w, t.w),
          H: ty + TITLE_ROWS + t.h,
        };
        if (better(cand, out)) out = cand;
      }
    }
    return out!;
  };

  if (tall || t3.length === 0 || grok.length === 0) {
    best = stacked();
  } else {
    for (let gw = 7; gw <= avail - 8; gw++) {
      for (const tc of [3, 2]) {
        const g = block(grok, gw);
        const t = block(t3, avail - g.w - GAP * 3, tc);
        if (t.w + g.w + GAP * 3 > avail && best) continue;
        const cand: Arr = {
          g,
          t,
          gx: 0,
          gy: TITLE_ROWS,
          tx: g.w + GAP * 3,
          ty: TITLE_ROWS,
          W: g.w + GAP * 3 + t.w,
          H: TITLE_ROWS + Math.max(g.h, t.h),
        };
        if (better(cand, best)) best = cand;
      }
    }
    if (!best) best = stacked();
    // A side-by-side office much taller than the screen reads worse than stacking.
    const s = stacked();
    if (best.H > tilesH && s.H <= tilesH && s.W <= avail) best = s;
  }

  const cols = best.W + mx * 2;
  const rows = best.H + MARGIN * 2;
  const tiles: TileTypeVal[] = new Array(cols * rows).fill(TileType.VOID);
  const tileColors: Array<ColorValue | null> = new Array(cols * rows).fill(null);
  const furniture: PlacedFurniture[] = [];
  const set = (c: number, r: number, t: TileTypeVal, color: ColorValue | null) => {
    tiles[r * cols + c] = t;
    tileColors[r * cols + c] = color;
  };

  const districts: District[] = [];
  const build = (kind: 'grok' | 't3', p: Packed, ox: number, oy: number) => {
    const baseX = ox + mx;
    const baseY = oy + MARGIN;
    const rooms: PlacedRoom[] = [];
    for (const it of p.items) {
      const x = baseX + it.x;
      const y = baseY + it.y;
      const wallRow = y + 1;
      const floorTop = y + 2;
      const floorBottom = y + it.h - 1;
      for (let c = x; c < x + it.w; c++) set(c, wallRow, TileType.WALL, WALL_COLOR[kind]);
      for (let r = floorTop; r <= floorBottom; r++) {
        set(x, r, TileType.WALL, WALL_COLOR[kind]);
        set(x + it.w - 1, r, TileType.WALL, WALL_COLOR[kind]);
        for (let c = x + 1; c < x + it.w - 1; c++) set(c, r, FLOOR[kind], FLOOR_COLOR[kind]);
      }
      const seats = new Map<number, string>();
      const units = Math.max(it.spec.shown.length, 1);
      const tag = it.spec.key.replace(/[^a-zA-Z0-9]/g, '');
      for (let i = 0; i < units; i++) {
        const ux = x + 1 + 1 + (i % it.cols) * UNIT;
        const uy = floorTop + 1 + Math.floor(i / it.cols) * UNIT;
        furniture.push({ uid: `desk-${tag}-${i}`, type: 'DESK_FRONT', col: ux, row: uy });
        furniture.push({ uid: `pc-${tag}-${i}`, type: 'PC_FRONT_OFF', col: ux + 1, row: uy });
        const seat = `seat-${tag}-${i}`;
        furniture.push({ uid: seat, type: 'CUSHIONED_BENCH', col: ux + 1, row: uy + 2 });
        const m = it.spec.shown[i];
        if (m) seats.set(m.charId, seat);
      }
      // A plant in the bottom-right corner of every room.
      furniture.push({
        uid: `plant-${tag}`,
        type: kind === 'grok' ? 'PLANT' : 'PLANT_2',
        col: x + it.w - 2,
        row: floorBottom - 1,
      });
      const floor: Array<{ col: number; row: number }> = [];
      for (let r = floorTop; r <= floorBottom; r++) {
        for (let c = x + 1; c < x + it.w - 1; c++) floor.push({ col: c, row: r });
      }
      rooms.push({
        spec: it.spec,
        rect: { x, y, w: it.w, h: it.h },
        label: { x, y, w: it.w, h: 2 },
        floor,
        seats,
      });
    }
    districts.push({
      kind,
      title: { x: baseX, y: baseY - TITLE_ROWS, w: Math.max(p.w, 7), h: TITLE_ROWS },
      rooms,
    });
  };
  build('grok', best.g, best.gx, best.gy);
  build('t3', best.t, best.tx, best.ty);

  const layout: OfficeLayout = { version: 1, cols, rows, tiles, tileColors, furniture };
  return { layout, cols, rows, districts };
}
