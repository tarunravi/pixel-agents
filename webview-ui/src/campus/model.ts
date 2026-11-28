import type { AgentStatus, Member, RoomSpec, Snapshot } from './types.js';

export const MAX_SHOWN = 6;

const T3_ORDER: Record<AgentStatus, number> = { running: 0, error: 1, idle: 2, settled: 3 };

export function isSnapshot(v: unknown): v is Snapshot {
  const s = v as Snapshot;
  return !!s && Array.isArray(s.botRooms) && Array.isArray(s.machines);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Rooms for the snapshot: one per Grok bot room, one per T3 machine. */
export function buildRooms(snap: Snapshot): { grok: RoomSpec[]; t3: RoomSpec[] } {
  let next = 1;
  const grok: RoomSpec[] = snap.botRooms.map((room) => {
    const key = `g:${room.id}`;
    const members: Member[] = room.bots.map((bot) => {
      const status = bot.status ?? 'idle';
      return {
        charId: next++,
        kind: 'grok',
        name: bot.name,
        status,
        working: status === 'active',
        bot,
        roomKey: key,
      };
    });
    const active = members.filter((m) => m.working).length;
    const solo = members.length === 1 && members[0].name === room.name;
    const bits = solo ? [] : [plural(members.length, 'bot')];
    if (active) bits.push(solo ? 'working' : `${active} active`);
    return {
      key,
      kind: 'grok',
      title: room.name,
      sub: bits.join(' · '),
      members,
      shown: members.slice(0, MAX_SHOWN),
      botRoom: room,
    };
  });

  const t3: RoomSpec[] = snap.machines.map((machine) => {
    const key = `t:${machine.id}`;
    const members: Member[] = [...machine.agents]
      .sort((a, b) => T3_ORDER[a.status] - T3_ORDER[b.status])
      .map((agent) => ({
        charId: next++,
        kind: 't3',
        name: agent.project,
        status: agent.status,
        working: agent.status === 'running',
        agent,
        roomKey: key,
      }));
    const running = members.filter((m) => m.status === 'running').length;
    const errors = members.filter((m) => m.status === 'error').length;
    const bits = [plural(members.length, 'thread')];
    if (running) bits.push(`${running} running`);
    if (errors) bits.push(`${errors} need${errors === 1 ? 's' : ''} you`);
    return {
      key,
      kind: 't3',
      title: machine.name,
      sub: bits.join(' · '),
      members,
      shown: members.slice(0, MAX_SHOWN),
      machine,
    };
  });
  return { grok, t3 };
}

export const BOT_LABEL: Record<string, string> = {
  active: 'Working',
  idle: 'Idle',
  away: 'Away',
};
export const T3_LABEL: Record<string, string> = {
  running: 'Running',
  idle: 'Idle',
  settled: 'Done',
  error: 'Needs you',
};

const TZ = 'America/New_York';

export function shortStamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  try {
    const hm = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      hour: 'numeric',
      minute: '2-digit',
    }).format(ms);
    const age = Date.now() - ms;
    if (age < 86_400_000 && age > -60_000) return `${hm} ET`;
    const day = new Intl.DateTimeFormat('en-US', {
      timeZone: TZ,
      month: 'short',
      day: 'numeric',
    }).format(ms);
    return `${day}, ${hm} ET`;
  } catch {
    return iso.slice(11, 16);
  }
}

export function ago(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const delta = now - ms;
  if (delta < 60_000) return 'just now';
  const min = Math.round(delta / 60_000);
  if (min < 60) return `${min}m ago`;
  const hours = Math.round(min / 60);
  if (hours < 36) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
