/** The bot-campus snapshot (/data.json), as written by bot-campus scripts/build-snapshot.mjs. */
export type BotStatus = 'active' | 'idle' | 'away';
export type AgentStatus = 'running' | 'idle' | 'settled' | 'error';

export interface Routine {
  name: string;
  schedule?: string;
  timing?: string;
  enabled: boolean;
  nextRunAt?: string;
}

export interface Bot {
  id: string;
  name: string;
  role?: string;
  avatar?: { shape?: string; color?: string };
  status?: BotStatus;
  lastActiveAt?: string;
  /** Background helpers (subagents) running now: a count only. */
  activeSubagents?: number;
  routines?: Routine[];
}

export interface BotRoom {
  id: string;
  name: string;
  bots: Bot[];
}

export interface Agent {
  id: string;
  project: string;
  status: AgentStatus;
  model?: string;
  provider?: string;
  updatedAt?: string;
}

export interface Machine {
  id: string;
  name: string;
  agents: Agent[];
}

export interface Snapshot {
  updatedAt?: string;
  usage?: { weeklyPct?: number };
  botRooms: BotRoom[];
  machines: Machine[];
}

/** One character in the office: a Grok bot or a T3 thread. */
export interface Member {
  charId: number;
  kind: 'grok' | 't3';
  name: string;
  /** 'active' | 'idle' | 'away' for bots, the thread status for T3. */
  status: string;
  working: boolean;
  bot?: Bot;
  agent?: Agent;
  /** A background helper of `bot` (drawn as an extra typing character in its room). */
  helperOf?: Bot;
  roomKey: string;
}

export interface RoomSpec {
  key: string;
  kind: 'grok' | 't3';
  title: string;
  /** Short second line: counts and state. */
  sub: string;
  members: Member[];
  /** Members drawn as characters (a room holds at most MAX_SHOWN). */
  shown: Member[];
  machine?: Machine;
  botRoom?: BotRoom;
  /** Routines across the room's bots (for the label badge). */
  routineCount: number;
  routinesActive: number;
  helperCount: number;
}
