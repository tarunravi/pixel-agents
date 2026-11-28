import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { CanvasHandle, Selection } from './CampusCanvas.js';
import { CampusCanvas } from './CampusCanvas.js';
import { ago, BOT_LABEL, buildRooms, isSnapshot, shortStamp, T3_LABEL } from './model.js';
import { lockPageZoom } from './pageZoom.js';
import { formatSchedule } from './schedule.mjs';
import type { Bot, Member, RoomSpec, Routine, Snapshot } from './types.js';

const PANELS_KEY = 'campus-panels';
const REFRESH_MS = 60_000;

type Tab = 'grok' | 't3' | 'now';

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return vp;
}

function useSnapshot(): { snap: Snapshot | null; sample: boolean; error: string | null } {
  const [state, setState] = useState<{ snap: Snapshot | null; sample: boolean; error: string | null }>({
    snap: null,
    sample: false,
    error: null,
  });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch('/data.json', { cache: 'no-store', credentials: 'same-origin' });
        const j = r.ok ? await r.json() : null;
        if (isSnapshot(j)) {
          if (alive) setState({ snap: j, sample: false, error: null });
          return;
        }
      } catch {
        /* fall through to the sample */
      }
      try {
        const r = await fetch('/sample-data.json', { cache: 'no-store' });
        const j = await r.json();
        if (alive && isSnapshot(j)) setState((s) => (s.snap && !s.sample ? s : { snap: j, sample: true, error: null }));
      } catch (e) {
        if (alive) setState((s) => ({ ...s, error: String(e) }));
      }
    };
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return state;
}

function readPanels(defaultOpen: boolean): { left: boolean; right: boolean } {
  try {
    const raw = localStorage.getItem(PANELS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { left?: unknown; right?: unknown };
      return {
        left: typeof p.left === 'boolean' ? p.left : defaultOpen,
        right: typeof p.right === 'boolean' ? p.right : defaultOpen,
      };
    }
  } catch {
    /* ignore */
  }
  return { left: defaultOpen, right: defaultOpen };
}

export function CampusApp() {
  const vp = useViewport();
  const tall = vp.h > vp.w;
  const { snap, sample, error } = useSnapshot();
  const rooms = useMemo(() => (snap ? buildRooms(snap) : { grok: [], t3: [] }), [snap]);
  const [selection, setSelection] = useState<Selection>(null);
  const [panels, setPanels] = useState(() => readPanels(window.innerWidth >= 1000));
  const [tab, setTab] = useState<Tab | null>(null);
  const [zoom, setZoom] = useState<{ zoom: number; min: number; max: number } | null>(null);
  const canvas = useRef<CanvasHandle>(null);

  useEffect(
    () =>
      lockPageZoom((step) => {
        if (step === 'fit') canvas.current?.fit();
        else canvas.current?.zoomBy(step);
      }),
    [],
  );

  const togglePanel = (side: 'left' | 'right') => {
    setPanels((p) => {
      const next = { ...p, [side]: !p[side] };
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Keep the selection pointing at the latest snapshot's objects.
  useEffect(() => {
    setSelection((sel) => {
      if (!sel) return sel;
      const all = [...rooms.grok, ...rooms.t3];
      if (sel.type === 'room') {
        const r = all.find((x) => x.key === sel.room.key);
        return r ? { type: 'room', room: r } : null;
      }
      const key = sel.member.bot?.id ?? sel.member.agent?.id;
      for (const r of all) {
        const m = r.members.find((x) => (x.bot?.id ?? x.agent?.id) === key);
        if (m) return { type: 'member', member: m };
      }
      return null;
    });
  }, [rooms]);

  const select = useCallback(
    (s: Selection) => {
      setSelection(s);
      if (tall && s) setTab('now');
    },
    [tall],
  );

  const allRooms = [...rooms.grok, ...rooms.t3];
  const roomOf = (m: Member) => allRooms.find((r) => r.key === m.roomKey);

  const weekly = snap?.usage?.weeklyPct;

  const header = (
    <header className="top">
      <div className="brand">
        <span className="brand-name">Bot Campus</span>
        <span className="legend">
          <span className="key grok">Grok</span>
          <span className="key t3">T3</span>
        </span>
      </div>
      <div className="top-right">
        {typeof weekly === 'number' && <Usage pct={weekly} />}
        {snap?.updatedAt && (
          <span className="updated" title={shortStamp(snap.updatedAt)}>
            {sample ? 'Sample data' : `Updated ${ago(snap.updatedAt)}`}
          </span>
        )}
      </div>
    </header>
  );

  const stage = (
    <main className="stage">
      {snap ? (
        <CampusCanvas
          ref={canvas}
          grok={rooms.grok}
          t3={rooms.t3}
          tall={tall}
          selection={selection}
          onSelect={select}
          onZoomChange={setZoom}
        />
      ) : (
        <div className="loading">{error ? 'Could not load the campus.' : 'Loading the campus…'}</div>
      )}
      <div className="zoom" role="group" aria-label="Zoom the campus">
        <button type="button" aria-label="Zoom out" disabled={!!zoom && zoom.zoom <= zoom.min} onClick={() => canvas.current?.zoomBy(-1)}>
          −
        </button>
        <button type="button" aria-label="Fit" className="fit" onClick={() => canvas.current?.fit()}>
          ⤢
        </button>
        <button type="button" aria-label="Zoom in" disabled={!!zoom && zoom.zoom >= zoom.max} onClick={() => canvas.current?.zoomBy(1)}>
          +
        </button>
      </div>
      {!tall && (
        <>
          <EdgeToggle side="left" open={panels.left} label="room list" onClick={() => togglePanel('left')} />
          <EdgeToggle side="right" open={panels.right} label="details" onClick={() => togglePanel('right')} />
        </>
      )}
    </main>
  );

  const list = (which: 'grok' | 't3' | 'both') => (
    <RoomList
      grok={which === 't3' ? [] : rooms.grok}
      t3={which === 'grok' ? [] : rooms.t3}
      selection={selection}
      onSelect={select}
    />
  );

  const details = (
    <Details
      selection={selection}
      grok={rooms.grok}
      t3={rooms.t3}
      onSelect={select}
      roomOf={roomOf}
      onClear={() => setSelection(null)}
    />
  );

  if (tall) {
    return (
      <div className="app is-tall">
        {header}
        {stage}
        {tab && (
          <section className="sheet" aria-label={tab}>
            <button type="button" className="sheet-close" aria-label="Close panel" onClick={() => setTab(null)}>
              <Chevron dir="down" />
            </button>
            <div className="sheet-body">{tab === 'now' ? details : list(tab)}</div>
          </section>
        )}
        <nav className="tabs">
          {(
            [
              ['grok', 'Grok bots'],
              ['t3', 'T3 code'],
              ['now', selection ? 'Details' : 'Now'],
            ] as Array<[Tab, string]>
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              className={`tab tab-${t}${tab === t ? ' is-on' : ''}`}
              aria-pressed={tab === t}
              onClick={() => setTab(tab === t ? null : t)}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <div className="app is-wide">
      {header}
      <div className="body">
        <aside className={`panel left${panels.left ? '' : ' is-closed'}`} aria-hidden={!panels.left}>
          {panels.left && list('both')}
        </aside>
        {stage}
        <aside className={`panel right${panels.right ? '' : ' is-closed'}`} aria-hidden={!panels.right}>
          {panels.right && details}
        </aside>
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' | 'down' | 'up' }) {
  const d = { left: 'M10 3 5 8l5 5', right: 'M6 3l5 5-5 5', down: 'M3 6l5 5 5-5', up: 'M3 10l5-5 5 5' }[dir];
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EdgeToggle({ side, open, label, onClick }: { side: 'left' | 'right'; open: boolean; label: string; onClick: () => void }) {
  const dir = side === 'left' ? (open ? 'left' : 'right') : open ? 'right' : 'left';
  return (
    <button
      type="button"
      className={`edge edge-${side}`}
      aria-label={`${open ? 'Hide' : 'Show'} ${label}`}
      aria-expanded={open}
      title={`${open ? 'Hide' : 'Show'} ${label}`}
      onClick={onClick}
    >
      <Chevron dir={dir} />
    </button>
  );
}

function Usage({ pct }: { pct: number }) {
  const v = Math.max(0, Math.min(100, pct));
  const level = v >= 85 ? 'hot' : v >= 60 ? 'warm' : 'ok';
  return (
    <span className={`usage ${level}`} title="Weekly usage">
      <span className="usage-label">Week</span>
      <span className="battery" aria-hidden="true">
        <span className="fill" style={{ width: `${v}%` }} />
      </span>
      <span className="usage-pct">{Math.round(v)}%</span>
    </span>
  );
}

/** The bot's avatar colour from the snapshot; undefined falls back to the CSS dot colour. */
function dotColor(bot?: Bot): string | undefined {
  const c = bot?.avatar?.color;
  return c && /^#[0-9a-f]{3,8}$/i.test(c) ? c : undefined;
}

function statusClass(m: Member): string {
  return `st-${m.status}`;
}

function RoomList({
  grok,
  t3,
  selection,
  onSelect,
}: {
  grok: RoomSpec[];
  t3: RoomSpec[];
  selection: Selection;
  onSelect: (s: Selection) => void;
}) {
  const selRoom = selection?.type === 'room' ? selection.room.key : null;
  const selMember = selection?.type === 'member' ? selection.member.charId : null;
  return (
    <div className="list">
      {grok.length > 0 && (
        <section className="list-sec grok">
          <h2>
            Grok bots <span className="count">{grok.reduce((n, r) => n + r.members.length, 0)}</span>
          </h2>
          {grok.map((r) => {
            const solo = r.members.length === 1 && r.members[0].name === r.title;
            return (
              <div key={r.key} className={`room-row${selRoom === r.key ? ' is-sel' : ''}`}>
                <button type="button" className="room-head" onClick={() => onSelect(solo ? { type: 'member', member: r.members[0] } : { type: 'room', room: r })}>
                  {solo && <span className="dot" style={{ background: dotColor(r.members[0].bot) }} />}
                  <span className="room-name">{r.title}</span>
                  <span className="room-meta">{solo ? BOT_LABEL[r.members[0].status] : r.sub}</span>
                </button>
                {!solo && (
                  <ul className="chips">
                    {r.members.map((m) => (
                      <li key={m.charId}>
                        <button
                          type="button"
                          className={`chip ${statusClass(m)}${selMember === m.charId ? ' is-sel' : ''}`}
                          onClick={() => onSelect({ type: 'member', member: m })}
                        >
                          <span className="dot" style={{ background: dotColor(m.bot) }} />
                          <span className="chip-name">{m.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <RoutineLines bots={r.members.map((m) => m.bot!).filter(Boolean)} compact />
              </div>
            );
          })}
        </section>
      )}
      {t3.length > 0 && (
        <section className="list-sec t3">
          <h2>
            T3 code <span className="count">{t3.reduce((n, r) => n + r.members.length, 0)}</span>
          </h2>
          {t3.map((r) => {
            const counts = countBy(r.members);
            return (
              <div key={r.key} className={`room-row${selRoom === r.key ? ' is-sel' : ''}`}>
                <button type="button" className="room-head" onClick={() => onSelect({ type: 'room', room: r })}>
                  <span className="room-name">{r.title}</span>
                  <span className="room-meta">{r.members.length} threads</span>
                </button>
                <ul className="chips">
                  {(['running', 'error', 'idle', 'settled'] as const)
                    .filter((s) => counts[s])
                    .map((s) => (
                      <li key={s}>
                        <span className={`chip static st-${s}`}>
                          <span className="dot" />
                          <span className="chip-name">
                            {counts[s]} {T3_LABEL[s].toLowerCase()}
                          </span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

function countBy(members: Member[]): Record<string, number> {
  const c: Record<string, number> = {};
  for (const m of members) c[m.status] = (c[m.status] ?? 0) + 1;
  return c;
}

function routineText(r: Routine): string {
  const when = r.schedule ? formatSchedule(r.schedule) : r.timing ?? '';
  const bits = [when, r.enabled ? 'Active' : 'Paused'];
  if (r.nextRunAt) {
    const s = shortStamp(r.nextRunAt);
    if (s) bits.push(`next ${s}`);
  }
  return bits.filter(Boolean).join(' · ');
}

function RoutineLines({ bots, compact }: { bots: Bot[]; compact?: boolean }) {
  const lines = bots.flatMap((b) => (b.routines ?? []).map((r) => ({ bot: b, r })));
  if (!lines.length) return null;
  return (
    <ul className={`routines${compact ? ' compact' : ''}`}>
      {lines.map(({ bot, r }, i) => (
        <li key={i} className={r.enabled ? '' : 'paused'}>
          <span className="r-name">
            {bots.length > 1 ? `${bot.name}: ` : ''}
            {r.name}
          </span>
          <span className="r-when">{routineText(r)}</span>
        </li>
      ))}
    </ul>
  );
}

function Row({ k, v }: { k: string; v?: string }) {
  if (!v) return null;
  return (
    <div className="kv">
      <span className="k">{k}</span>
      <span className="v">{v}</span>
    </div>
  );
}

function Details({
  selection,
  grok,
  t3,
  onSelect,
  roomOf,
  onClear,
}: {
  selection: Selection;
  grok: RoomSpec[];
  t3: RoomSpec[];
  onSelect: (s: Selection) => void;
  roomOf: (m: Member) => RoomSpec | undefined;
  onClear: () => void;
}) {
  if (selection?.type === 'member') {
    const m = selection.member;
    const room = roomOf(m);
    if (m.kind === 'grok' && m.bot) {
      const b = m.bot;
      return (
        <div className="details grok">
          <DetailHead kind="grok" title={b.name} onClear={onClear} color={dotColor(b)} />
          <Row k="Room" v={room && room.title !== b.name ? room.title : undefined} />
          <Row k="Role" v={b.role} />
          <Row k="Status" v={BOT_LABEL[m.status]} />
          <Row k="Last active" v={b.lastActiveAt ? `${shortStamp(b.lastActiveAt)} (${ago(b.lastActiveAt)})` : undefined} />
          <h3>Routines</h3>
          {b.routines?.length ? <RoutineLines bots={[b]} /> : <p className="muted">No routines published for this bot.</p>}
        </div>
      );
    }
    const a = m.agent!;
    return (
      <div className="details t3">
        <DetailHead kind="t3" title={a.project} onClear={onClear} />
        <Row k="Machine" v={room?.title} />
        <Row k="Status" v={T3_LABEL[a.status]} />
        <Row k="Model" v={a.model} />
        <Row k="Provider" v={a.provider} />
        <Row k="Updated" v={a.updatedAt ? `${shortStamp(a.updatedAt)} (${ago(a.updatedAt)})` : undefined} />
      </div>
    );
  }
  if (selection?.type === 'room') {
    const r = selection.room;
    return (
      <div className={`details ${r.kind}`}>
        <DetailHead kind={r.kind} title={r.title} onClear={onClear} />
        <p className="muted">{r.sub}</p>
        <ul className="members">
          {r.members.map((m) => (
            <li key={m.charId}>
              <button type="button" className={statusClass(m)} onClick={() => onSelect({ type: 'member', member: m })}>
                <span className="dot" style={m.kind === 'grok' ? { background: dotColor(m.bot) } : undefined} />
                <span className="m-name">{m.name}</span>
                <span className="m-status">
                  {m.kind === 'grok' ? BOT_LABEL[m.status] : `${T3_LABEL[m.status]}${m.agent?.model ? ` · ${m.agent.model}` : ''}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {r.kind === 'grok' && <RoutineLines bots={r.members.map((m) => m.bot!).filter(Boolean)} />}
      </div>
    );
  }
  // Nothing selected: what's happening now.
  const bots = grok.flatMap((r) => r.members);
  const threads = t3.flatMap((r) => r.members);
  const active = bots.filter((m) => m.working);
  const running = threads.filter((m) => m.status === 'running');
  const needs = threads.filter((m) => m.status === 'error');
  const next = bots
    .flatMap((m) => (m.bot?.routines ?? []).filter((r) => r.enabled && r.nextRunAt).map((r) => ({ m, r })))
    .sort((a, b) => Date.parse(a.r.nextRunAt!) - Date.parse(b.r.nextRunAt!))
    .slice(0, 5);
  const group = (title: string, ms: Member[], cls: string) =>
    ms.length > 0 && (
      <>
        <h3>{title}</h3>
        <ul className="members">
          {ms.map((m) => (
            <li key={m.charId}>
              <button type="button" className={cls} onClick={() => onSelect({ type: 'member', member: m })}>
                <span className="dot" style={m.kind === 'grok' ? { background: dotColor(m.bot) } : undefined} />
                <span className="m-name">{m.name}</span>
                <span className="m-status">{roomOf(m)?.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  return (
    <div className="details now">
      <h2 className="d-title">Now</h2>
      <div className="stats">
        <Stat n={bots.length} label="Grok bots" cls="grok" />
        <Stat n={threads.length} label="T3 threads" cls="t3" />
        <Stat n={running.length + active.length} label="working" cls="run" />
        <Stat n={needs.length} label="need you" cls="err" />
      </div>
      {group('Working', [...active, ...running], 'st-running')}
      {group('Needs you', needs, 'st-error')}
      {next.length > 0 && (
        <>
          <h3>Next routines</h3>
          <ul className="routines">
            {next.map(({ m, r }, i) => (
              <li key={i}>
                <span className="r-name">
                  {m.name}: {r.name}
                </span>
                <span className="r-when">{routineText(r)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {!active.length && !running.length && !needs.length && <p className="muted">All quiet. Tap a room or a character for details.</p>}
    </div>
  );
}

function Stat({ n, label, cls }: { n: number; label: string; cls: string }) {
  return (
    <div className={`stat ${cls}`}>
      <span className="n">{n}</span>
      <span className="l">{label}</span>
    </div>
  );
}

function DetailHead({ kind, title, onClear, color }: { kind: 'grok' | 't3'; title: string; onClear: () => void; color?: string }) {
  return (
    <div className="d-head">
      <span className={`kind ${kind}`}>{kind === 'grok' ? 'Grok' : 'T3'}</span>
      {color && <span className="dot" style={{ background: color }} />}
      <h2 className="d-title">{title}</h2>
      <button type="button" className="d-clear" aria-label="Clear selection" onClick={onClear}>
        ×
      </button>
    </div>
  );
}
