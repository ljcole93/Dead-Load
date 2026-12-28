// How loud each sound should be, worked out from what the plant reads and where
// the player stands. It only listens, and makes no noise itself.
import data from '../data/sounds.json' with { type: 'json' };
import type { Alarms } from '../sim/alarms.ts';
import type { Readings } from '../sim/plant.ts';
import { STATION } from './layout.ts';
import { CONTROL_ROOM, HALLS, type HallName, within } from './rooms.ts';
import { OUTLETS } from './steam.ts';

export type VoiceName = keyof typeof data.voices;
export const VOICES = Object.keys(data.voices) as VoiceName[];

export interface Point {
  x: number;
  y: number;
  z: number;
}

type Room = HallName | 'control' | 'outside';

const middle = (points: readonly Point[]): Point => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
});

/** The middle of every machine on the map with this name. */
function machine(name: string): Point {
  const found = STATION.EQUIPMENT.filter((e) => e.name === name);
  if (found.length === 0) throw new Error(`Nothing on the map is called ${name}`);
  return middle(found.map((e) => ({ x: (e.minX + e.maxX) / 2, y: (e.bottom + e.top) / 2, z: (e.minZ + e.maxZ) / 2 })));
}

/** Where each sound comes from. The safety valves are heard where they blow out, at the ends of their pipes. */
export const SOURCES = Object.fromEntries(
  VOICES.map((name) => [name, name === 'safetyValves' ? middle(OUTLETS.map((o) => o.at)) : machine(data.voices[name].at)]),
) as Record<VoiceName, Point>;

/** The rooms a listener is in. In a doorway that can be two. */
function roomsAt({ x, y, z }: Point): Room[] {
  const margin = data.doorwayMetres;
  const rooms: Room[] = (Object.keys(HALLS) as HallName[]).filter((n) => within(HALLS[n], x, y, z, margin));
  if (within(CONTROL_ROOM, x, y, z, margin)) rooms.push('control');
  return rooms.length ? rooms : ['outside'];
}

/** Whether each machine is turning, from 0, stopped, to 1, at full speed. */
export type Spins = Record<'airFan' | 'exhaustFan' | 'feedPumpA' | 'feedPumpB', number>;

export const spinsNow = ({ running }: Readings): Spins => ({
  airFan: Number(running.airFan),
  exhaustFan: Number(running.exhaustFan),
  feedPumpA: Number(running.feedPumpA),
  feedPumpB: Number(running.feedPumpB),
});

/** A machine takes a moment to run up, and longer to run down. */
export function stepSpins(spins: Spins, now: Readings, seconds: number): Spins {
  const step = (name: keyof Spins): number =>
    now.running[name] ? Math.min(1, spins[name] + seconds / data.runUpSeconds) : Math.max(0, spins[name] - seconds / data.runDownSeconds);
  return { airFan: step('airFan'), exhaustFan: step('exhaustFan'), feedPumpA: step('feedPumpA'), feedPumpB: step('feedPumpB') };
}

export interface Voice {
  /** Its peak, out of 1. */
  gain: number;
  /** How fast its loop plays. 1 is as made. */
  pitch: number;
  /** Everything above this is cut down, which is how a wall dulls it. */
  cutoff: number;
}

/** What the data can say about a voice's carrying. Left out, it is as the rest. */
interface Voicing {
  volume: number;
  clearIn: string[];
  nearMetres?: number;
  falloff?: number;
  wallGain?: number;
  wallHz?: number;
}

export type Mix = Record<VoiceName, Voice>;

/** The alarm panel sounds while anything is unacknowledged, and is dead with the board. */
const alarmSounding = (now: Readings, alarms: Alarms): boolean => now.gaugesLive && alarms.lit.some((a) => a.sounding);

/** How hard each thing is sounding, before distance. */
function levels(spins: Spins, now: Readings, alarms: Alarms): Record<VoiceName, number> {
  const open = now.safetyValves;
  return {
    ...spins,
    safetyValves: open > 0 ? data.leastOpen + (1 - data.leastOpen) * open : 0,
    alarm: alarmSounding(now, alarms) ? 1 : 0,
  };
}

/** What is heard at this spot, usually the player's eyes. */
export function mixAt(spins: Spins, now: Readings, alarms: Alarms, ear: Point): Mix {
  const rooms = roomsAt(ear);
  const level = levels(spins, now, alarms);
  const voices = VOICES.map((name) => {
    // A voice can carry in its own way.
    const voice: Voicing = data.voices[name];
    const at = SOURCES[name];
    const away = Math.hypot(ear.x - at.x, ear.y - at.y, ear.z - at.z);
    const full = voice.nearMetres ?? data.nearMetres;
    const near = (full / Math.max(full, away)) ** (voice.falloff ?? data.falloff);
    const clear = rooms.some((room) => voice.clearIn.includes(room));
    const spin = name in spins ? spins[name as keyof Spins] : 1;
    return {
      name,
      gain: voice.volume * level[name] * near * (clear ? 1 : (voice.wallGain ?? data.wallGain)),
      pitch: data.slowPitch + (1 - data.slowPitch) * spin,
      cutoff: clear ? data.openHz : (voice.wallHz ?? data.wallHz),
    };
  });
  // Everything peaking together must still fit, so the lot is turned down if it would not.
  const total = voices.reduce((sum, v) => sum + v.gain, 0);
  const room = Math.min(1, data.mostAtOnce / total);
  return Object.fromEntries(voices.map(({ name, gain, ...v }) => [name, { gain: gain * room, ...v }])) as Mix;
}
