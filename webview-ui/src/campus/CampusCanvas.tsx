/**
 * The office canvas: the pixel-agents engine (OfficeState + renderFrame) driven by the
 * campus snapshot, with its own pan / pinch / wheel zoom. Only this element zooms; the
 * page itself never does (see pageZoom.ts).
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { startGameLoop } from '../office/engine/gameLoop.js';
import { OfficeState } from '../office/engine/officeState.js';
import { renderFrame } from '../office/engine/renderer.js';
import { mapOffset } from '../office/projection.js';
import { getLoadedCharacterCount } from '../office/sprites/spriteData.js';
import { TILE_SIZE } from '../office/types.js';
import type { CampusPlan, PlacedRoom } from './layout.js';
import { planCampus } from './layout.js';
import type { Member, RoomSpec } from './types.js';

export interface CanvasHandle {
  zoomBy(step: number): void;
  fit(): void;
}

export type Selection = { type: 'member'; member: Member } | { type: 'room'; room: RoomSpec } | null;

interface Props {
  grok: RoomSpec[];
  t3: RoomSpec[];
  tall: boolean;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onZoomChange?: (info: { zoom: number; min: number; max: number }) => void;
}

const MIN_CSS_TILE = 12;
const MAX_CSS_TILE = 40;
const ZOOM_CAP = 10;

interface View {
  plan: CampusPlan;
  zoom: number;
  pan: { x: number; y: number };
}

function choosePlan(grok: RoomSpec[], t3: RoomSpec[], tall: boolean, cw: number, ch: number, dpr: number) {
  const zMin = Math.max(1, Math.ceil((MIN_CSS_TILE * dpr) / TILE_SIZE - 1e-9));
  const zMax = Math.max(zMin, Math.floor((MAX_CSS_TILE * dpr) / TILE_SIZE));
  for (let z = zMax; z >= zMin; z--) {
    const tw = Math.floor((cw * dpr) / (TILE_SIZE * z));
    const th = Math.floor((ch * dpr) / (TILE_SIZE * z));
    if (tw < 9) continue;
    const plan = planCampus(grok, t3, tw, th, tall);
    if (plan.cols <= tw && plan.rows <= th) return { plan, zoom: z, fits: true };
  }
  const tw = Math.floor((cw * dpr) / (TILE_SIZE * zMin));
  const th = Math.floor((ch * dpr) / (TILE_SIZE * zMin));
  return { plan: planCampus(grok, t3, Math.max(tw, 9), th, tall), zoom: zMin, fits: false };
}

/** Pan that puts the top of the map at the top of the canvas (when it is taller). */
function topPan(plan: CampusPlan, zoom: number, cwDev: number, chDev: number): { x: number; y: number } {
  const mapH = plan.rows * TILE_SIZE * zoom;
  const mapW = plan.cols * TILE_SIZE * zoom;
  return {
    x: mapW > cwDev ? (mapW - cwDev) / 2 : 0,
    y: mapH > chDev ? (mapH - chDev) / 2 : 0,
  };
}

function clampPan(plan: CampusPlan, zoom: number, pan: { x: number; y: number }, cwDev: number, chDev: number) {
  const mapW = plan.cols * TILE_SIZE * zoom;
  const mapH = plan.rows * TILE_SIZE * zoom;
  // Keep the map covering the canvas when it is bigger, centred-ish when smaller.
  const limX = Math.max(0, (mapW - cwDev) / 2) + Math.min(mapW, cwDev) * 0.25;
  const limY = Math.max(0, (mapH - chDev) / 2) + Math.min(mapH, chDev) * 0.25;
  return {
    x: Math.max(-limX, Math.min(limX, pan.x)),
    y: Math.max(-limY, Math.min(limY, pan.y)),
  };
}

export const CampusCanvas = forwardRef<CanvasHandle, Props>(function CampusCanvas(
  { grok, t3, tall, selection, onSelect, onZoomChange },
  ref,
) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number; dpr: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  viewRef.current = view;
  const officeRef = useRef<OfficeState | null>(null);
  const selectedRef = useRef<number | null>(null);
  const fitRef = useRef<{ zoom: number; pan: { x: number; y: number } } | null>(null);
  const zMinRef = useRef(1);

  const members = useMemo(() => {
    const m = new Map<number, Member>();
    for (const r of [...grok, ...t3]) for (const x of r.members) m.set(x.charId, x);
    return m;
  }, [grok, t3]);

  selectedRef.current = selection?.type === 'member' ? selection.member.charId : null;

  // Track the container size.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // Draw at 2x or more even on 1x screens: integer office zoom then steps in half-tiles.
      const dpr = Math.max(2, Math.min(window.devicePixelRatio || 1, 3));
      setSize((prev) =>
        prev && prev.w === Math.round(r.width) && prev.h === Math.round(r.height) && prev.dpr === dpr
          ? prev
          : { w: Math.round(r.width), h: Math.round(r.height), dpr },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Focusing an off-screen label would scroll this overflow:hidden box; the office pans
    // itself, so keep the box pinned.
    const pin = () => {
      if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0);
    };
    el.addEventListener('scroll', pin);
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', pin);
    };
  }, []);

  // Plan the office for this size and data, and populate it.
  useEffect(() => {
    if (!size || size.w < 40 || size.h < 40) return;
    const { plan, zoom } = choosePlan(grok, t3, tall, size.w, size.h, size.dpr);
    zMinRef.current = Math.max(1, Math.ceil((MIN_CSS_TILE * size.dpr) / TILE_SIZE / 2));
    const cwDev = Math.round(size.w * size.dpr);
    const chDev = Math.round(size.h * size.dpr);
    const pan = topPan(plan, zoom, cwDev, chDev);
    fitRef.current = { zoom, pan };

    const office = new OfficeState(plan.layout);
    office.wanderAreas = new Map();
    const paletteCount = Math.max(1, getLoadedCharacterCount());
    let i = 0;
    for (const d of plan.districts) {
      for (const room of d.rooms) {
        for (const m of room.spec.shown) {
          const seat = room.seats.get(m.charId);
          const n = i++;
          office.addAgent(m.charId, n % paletteCount, Math.floor(n / paletteCount), seat, true);
          office.wanderAreas.set(m.charId, room.floor);
          applyState(office, m);
        }
      }
    }
    officeRef.current = office;
    setView({ plan, zoom, pan });
  }, [grok, t3, tall, size]);

  useEffect(() => {
    if (view && onZoomChange) onZoomChange({ zoom: view.zoom, min: zMinRef.current, max: ZOOM_CAP });
  }, [view, onZoomChange]);

  // Render loop.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size || !view) return;
    const cwDev = Math.round(size.w * size.dpr);
    const chDev = Math.round(size.h * size.dpr);
    canvas.width = cwDev;
    canvas.height = chDev;
    const loop = startGameLoop(canvas, {
      update: (dt) => officeRef.current?.update(dt),
      render: (ctx) => {
        const office = officeRef.current;
        const v = viewRef.current;
        if (!office || !v) return;
        const sel = selectedRef.current;
        const { offsetX, offsetY } = renderFrame(
          ctx,
          cwDev,
          chDev,
          office.tileMap,
          office.furniture,
          office.getCharacters(),
          v.zoom,
          v.pan.x,
          v.pan.y,
          {
            selectedAgentId: sel,
            hoveredAgentId: null,
            hoveredTile: null,
            seats: office.seats,
            characters: office.characters,
          },
          undefined,
          v.plan.layout.tileColors,
          v.plan.cols,
          v.plan.rows,
        );
        // Keep the selected character's name tag on it.
        const tag = tagRef.current;
        if (tag) {
          const ch = sel !== null ? office.characters.get(sel) : undefined;
          if (ch) {
            const x = (offsetX + ch.x * v.zoom) / size.dpr;
            const y = (offsetY + (ch.y - 26) * v.zoom) / size.dpr;
            tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
            tag.style.visibility = 'visible';
          } else {
            tag.style.visibility = 'hidden';
          }
        }
      },
    });
    return () => loop.stop();
  }, [size, view]);

  const setZoomAt = useCallback(
    (next: number, cssX?: number, cssY?: number) => {
      const v = viewRef.current;
      if (!v || !size) return;
      const z = Math.max(zMinRef.current, Math.min(ZOOM_CAP, Math.round(next)));
      if (z === v.zoom) return;
      const cwDev = Math.round(size.w * size.dpr);
      const chDev = Math.round(size.h * size.dpr);
      const px = (cssX ?? size.w / 2) * size.dpr;
      const py = (cssY ?? size.h / 2) * size.dpr;
      const o = mapOffset(cwDev, chDev, v.plan.cols, v.plan.rows, v.zoom, v.pan.x, v.pan.y);
      const wx = (px - o.offsetX) / v.zoom;
      const wy = (py - o.offsetY) / v.zoom;
      const mapW = v.plan.cols * TILE_SIZE * z;
      const mapH = v.plan.rows * TILE_SIZE * z;
      const pan = {
        x: px - wx * z - Math.floor((cwDev - mapW) / 2),
        y: py - wy * z - Math.floor((chDev - mapH) / 2),
      };
      setView({ ...v, zoom: z, pan: clampPan(v.plan, z, pan, cwDev, chDev) });
    },
    [size],
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomBy: (step) => {
        const v = viewRef.current;
        if (v) setZoomAt(v.zoom + step);
      },
      fit: () => {
        const v = viewRef.current;
        const f = fitRef.current;
        if (v && f) setView({ ...v, zoom: f.zoom, pan: f.pan });
      },
    }),
    [setZoomAt],
  );

  // Pointer input: drag to pan, pinch to zoom, tap to select.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !size) return;
    const pts = new Map<number, { x: number; y: number }>();
    let start: { x: number; y: number; moved: boolean } | null = null;
    let pinch: { dist: number; zoom: number } | null = null;
    const local = (e: PointerEvent | WheelEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const panBy = (dx: number, dy: number) => {
      const v = viewRef.current;
      if (!v) return;
      const cwDev = Math.round(size.w * size.dpr);
      const chDev = Math.round(size.h * size.dpr);
      setView({
        ...v,
        pan: clampPan(v.plan, v.zoom, { x: v.pan.x + dx * size.dpr, y: v.pan.y + dy * size.dpr }, cwDev, chDev),
      });
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer the browser no longer tracks */
      }
      const p = local(e);
      pts.set(e.pointerId, p);
      if (pts.size === 1) start = { ...p, moved: false };
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: viewRef.current?.zoom ?? 1 };
        if (start) start.moved = true;
      }
    };
    const move = (e: PointerEvent) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const p = local(e);
      pts.set(e.pointerId, p);
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const target = pinch.zoom * (dist / Math.max(1, pinch.dist));
        setZoomAt(target, (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      if (start && Math.hypot(p.x - start.x, p.y - start.y) > 6) start.moved = true;
      if (start?.moved) panBy(p.x - prev.x, p.y - prev.y);
    };
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0 && start && !start.moved && p) tap(p.x, p.y);
      if (pts.size === 0) start = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      if (e.ctrlKey || e.metaKey) {
        const v = viewRef.current;
        if (!v) return;
        // Trackpad pinch arrives as ctrl+wheel with small deltas: step once per gesture chunk.
        acc += -e.deltaY;
        if (Math.abs(acc) >= 40) {
          setZoomAt(v.zoom + Math.sign(acc), p.x, p.y);
          acc = 0;
        }
      } else {
        panBy(-e.deltaX, -e.deltaY);
      }
    };
    let acc = 0;
    const tap = (x: number, y: number) => {
      const v = viewRef.current;
      const office = officeRef.current;
      if (!v || !office) return;
      const cwDev = Math.round(size.w * size.dpr);
      const chDev = Math.round(size.h * size.dpr);
      const o = mapOffset(cwDev, chDev, v.plan.cols, v.plan.rows, v.zoom, v.pan.x, v.pan.y);
      const wx = (x * size.dpr - o.offsetX) / v.zoom;
      const wy = (y * size.dpr - o.offsetY) / v.zoom;
      const id = office.getCharacterAt(wx, wy);
      if (id !== null && members.has(id)) {
        onSelect({ type: 'member', member: members.get(id)! });
        return;
      }
      const col = Math.floor(wx / TILE_SIZE);
      const row = Math.floor(wy / TILE_SIZE);
      const room = roomAt(v.plan, col, row);
      onSelect(room ? { type: 'room', room: room.spec } : null);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [size, setZoomAt, members, onSelect]);

  // Labels: one per room over its top wall, one per district.
  const overlay = useMemo(() => {
    if (!view || !size) return null;
    const cwDev = Math.round(size.w * size.dpr);
    const chDev = Math.round(size.h * size.dpr);
    const o = mapOffset(cwDev, chDev, view.plan.cols, view.plan.rows, view.zoom, view.pan.x, view.pan.y);
    const tile = (TILE_SIZE * view.zoom) / size.dpr;
    const px = (c: number) => (o.offsetX + c * TILE_SIZE * view.zoom) / size.dpr;
    const py = (r: number) => (o.offsetY + r * TILE_SIZE * view.zoom) / size.dpr;
    const font = Math.max(9, Math.min(15, tile * 0.75));
    const showSub = tile >= 13;
    const selKey =
      selection?.type === 'room' ? selection.room.key : selection?.type === 'member' ? selection.member.roomKey : null;
    return { px, py, tile, font, showSub, selKey };
  }, [view, size, selection]);

  // A label that slides under a floating control (zoom buttons, panel arrows) hides until
  // it is clear again, so text never sits under other UI.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const controls = [...document.querySelectorAll<HTMLElement>('.zoom, .edge')].map((el) =>
      el.getBoundingClientRect(),
    );
    for (const el of wrap.querySelectorAll<HTMLElement>('[data-label]')) {
      const r = el.getBoundingClientRect();
      const hit = controls.some(
        (c) => Math.min(r.right, c.right) - Math.max(r.left, c.left) > 0 && Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 0,
      );
      el.style.visibility = hit ? 'hidden' : '';
    }
  });

  const selMember = selection?.type === 'member' ? selection.member : null;

  return (
    <div ref={wrapRef} className="cv-wrap" data-zoom={view?.zoom ?? 0}>
      <canvas
        ref={canvasRef}
        className="cv-canvas"
        style={{
          width: size?.w,
          height: size?.h,
          // A 1x screen gets the 2x drawing scaled down smoothly; 2x+ screens stay crisp.
          imageRendering: (window.devicePixelRatio || 1) >= 2 ? 'pixelated' : 'auto',
        }}
      />
      {view && overlay && (
        <div className="cv-overlay" aria-hidden={false}>
          {view.plan.districts.map((d) => (
            <div
              key={d.kind}
              className={`cv-district cv-${d.kind}`}
              data-label="district"
              style={{
                left: overlay.px(d.title.x),
                top: overlay.py(d.title.y),
                width: overlay.px(d.title.x + d.title.w) - overlay.px(d.title.x),
                height: overlay.py(d.title.y + d.title.h) - overlay.py(d.title.y),
                fontSize: Math.max(10, Math.min(18, overlay.tile * 0.78)),
              }}
            >
              <span className="cv-dot" />
              {d.kind === 'grok' ? 'GROK BOTS' : 'T3 CODE'}
            </div>
          ))}
          {view.plan.districts.flatMap((d) =>
            d.rooms.map((room) => (
              <RoomLabel
                key={room.spec.key}
                room={room}
                o={overlay}
                selected={overlay.selKey === room.spec.key}
                onClick={() => onSelect({ type: 'room', room: room.spec })}
              />
            )),
          )}
        </div>
      )}
      <div ref={tagRef} className={`cv-tag ${selMember?.kind ?? ''}`} style={{ visibility: 'hidden' }}>
        {selMember?.name}
      </div>
    </div>
  );
});

function RoomLabel({
  room,
  o,
  selected,
  onClick,
}: {
  room: PlacedRoom;
  o: { px: (c: number) => number; py: (r: number) => number; font: number; showSub: boolean };
  selected: boolean;
  onClick: () => void;
}) {
  const left = o.px(room.label.x);
  const top = o.py(room.label.y);
  const width = o.px(room.label.x + room.label.w) - left;
  const height = o.py(room.label.y + room.label.h) - top;
  const extra = room.spec.members.length - room.spec.shown.length;
  return (
    <button
      type="button"
      className={`cv-room cv-${room.spec.kind}${selected ? ' is-sel' : ''}`}
      data-label="room"
      style={{ left, top, width, height, fontSize: o.font }}
      onClick={onClick}
      title={`${room.spec.title} · ${room.spec.sub}`}
    >
      <span className="cv-room-title">
        <span className="cv-room-name">{room.spec.title}</span>
        {room.spec.routineCount > 0 && (
          <span
            className={`cv-badge cv-routines${room.spec.routinesActive ? '' : ' is-paused'}`}
            title={`${room.spec.routineCount} routine${room.spec.routineCount === 1 ? '' : 's'} (${room.spec.routinesActive} active)`}
          >
            <ClockIcon />
            {room.spec.routineCount}
          </span>
        )}
      </span>
      {o.showSub && (room.spec.sub || extra > 0) && (
        <span className="cv-room-sub">
          {[room.spec.sub, extra > 0 ? `+${extra} not drawn` : ''].filter(Boolean).join(' · ')}
        </span>
      )}
    </button>
  );
}

function ClockIcon() {
  return (
    <svg className="cv-clock" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6 3.2V6l2 1.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function roomAt(plan: CampusPlan, col: number, row: number): PlacedRoom | null {
  for (const d of plan.districts) {
    for (const r of d.rooms) {
      if (col >= r.rect.x && col < r.rect.x + r.rect.w && row >= r.rect.y && row < r.rect.y + r.rect.h) return r;
    }
  }
  return null;
}

/** Map a member's state onto the engine: working types at the desk, idle wanders the room,
 *  away rests in its chair, a T3 thread that needs you gets the permission bubble. */
function applyState(office: OfficeState, m: Member): void {
  if (m.working) {
    office.setAgentActive(m.charId, true);
    office.setAgentTool(m.charId, m.kind === 't3' ? 'Edit' : 'Working');
    return;
  }
  if (m.status === 'away' || m.status === 'settled') {
    office.restAgent(m.charId);
  } else {
    office.setAgentActive(m.charId, false);
  }
  if (m.status === 'error') office.showPermissionBubble(m.charId);
}
