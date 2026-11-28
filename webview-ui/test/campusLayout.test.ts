import { readFileSync } from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { planCampus } from '../src/campus/layout.js';
import { buildRooms, MAX_SHOWN } from '../src/campus/model.js';
import type { Snapshot } from '../src/campus/types.js';

const sample = JSON.parse(
  readFileSync(path.resolve(__dirname, '../campus-public/sample-data.json'), 'utf8'),
) as Snapshot;

describe('campus layout', () => {
  const { grok, t3 } = buildRooms(sample);
  for (const [w, h, tall] of [
    [24, 44, true],
    [40, 60, true],
    [55, 52, false],
    [90, 50, false],
  ] as const) {
    it(`places every room without overlap (${w}x${h}, ${tall ? 'tall' : 'wide'})`, () => {
      const plan = planCampus(grok, t3, w, h, tall);
      const rooms = plan.districts.flatMap((d) => d.rooms);
      expect(rooms).toHaveLength(grok.length + t3.length);
      for (let i = 0; i < rooms.length; i++) {
        const a = rooms[i].rect;
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w).toBeLessThanOrEqual(plan.cols);
        expect(a.y + a.h).toBeLessThanOrEqual(plan.rows);
        for (let j = i + 1; j < rooms.length; j++) {
          const b = rooms[j].rect;
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart).toBe(true);
        }
      }
      if (tall) {
        const [g, t] = plan.districts;
        expect(t.title.y).toBeGreaterThan(g.title.y);
      } else {
        const [g, t] = plan.districts;
        expect(t.title.x).toBeGreaterThan(g.title.x);
      }
    });
  }

  it('gives every drawn member its own seat', () => {
    const plan = planCampus(grok, t3, 40, 60, true);
    for (const room of plan.districts.flatMap((d) => d.rooms)) {
      expect(room.spec.shown.length).toBeLessThanOrEqual(MAX_SHOWN);
      expect(room.seats.size).toBe(room.spec.shown.length);
      const seats = new Set(room.seats.values());
      expect(seats.size).toBe(room.seats.size);
      for (const seat of seats) {
        expect(plan.layout.furniture.some((f) => f.uid === seat && f.type === 'CUSHIONED_BENCH')).toBe(true);
      }
    }
  });
});

describe('campus model: helpers and routines', () => {
  it('draws one typing helper per running subagent and counts routines', () => {
    const snap = structuredClone(sample);
    const bot = snap.botRooms[0].bots[0];
    bot.activeSubagents = 3;
    bot.routines = [
      { name: 'A', schedule: '0 * * * *', enabled: true },
      { name: 'B', schedule: '0 9 * * *', enabled: false },
    ];
    const { grok } = buildRooms(snap);
    const room = grok[0];
    expect(room.helperCount).toBe(3);
    expect(room.routineCount).toBe(2);
    expect(room.routinesActive).toBe(1);
    const helpers = room.members.filter((m) => m.helperOf);
    expect(helpers).toHaveLength(3);
    expect(helpers.every((m) => m.working && m.name.startsWith(`${bot.name} helper`))).toBe(true);
    expect(room.shown.length).toBeLessThanOrEqual(9);
    const plan = planCampus(grok, [], 40, 60, true);
    expect(plan.districts[0].rooms[0].seats.size).toBe(room.shown.length);
  });
});
