// What the signs you can see should be doing, worked out from what the plant
// reads. It only listens, and draws nothing itself.
import plant from '../data/plant.json' with { type: 'json' };
import data from '../data/signs.json' with { type: 'json' };
import sounds from '../data/sounds.json' with { type: 'json' };
import units from '../data/units.json' with { type: 'json' };
import { nextRandom } from '../sim/rng.ts';
import type { Motor, Readings } from '../sim/plant.ts';

export type Mover = keyof typeof data.movers;
export const MOVERS = Object.keys(data.movers) as Mover[];
/**
 * The movement each corner of a machine follows is a number: 0 stands still, then
 * one for each machine that shakes, and from this one on, one for each shaft.
 */
export const TURNING_FROM = 1 + MOVERS.length;

const share = (value: number): number => Math.min(1, Math.max(0, value));

/** How fast each machine is going: 0 is stopped and 1 full speed. Only the turbine can pass it. */
export type Speeds = Record<Mover, number>;

const each = <T>(value: (name: Mover) => T): Record<Mover, T> => Object.fromEntries(MOVERS.map((name) => [name, value(name)])) as Record<Mover, T>;

/** Where everything settles, if nothing changes. */
export const speedsNow = ({ running, motorSpeed, turbineSpeed }: Readings): Speeds =>
  each((name) => {
    if (name === 'turbine') return Math.max(0, turbineSpeed);
    // What has no drive goes flat out or not at all.
    return name in motorSpeed ? motorSpeed[name as Motor] : Number(running[name]);
  });

/** A machine takes a moment to run up and longer to run down, as its sound does. The turbine is where the plant has it. */
export function stepSpeeds(speeds: Speeds, now: Readings, seconds: number): Speeds {
  const target = speedsNow(now);
  return each((name) => {
    if (name === 'turbine') return target.turbine;
    return target[name] > speeds[name] ? Math.min(target[name], speeds[name] + seconds / sounds.runUpSeconds) : Math.max(target[name], speeds[name] - seconds / sounds.runDownSeconds);
  });
}

/** How far round each shaft is, in radians. */
export type Angles = Record<Mover, number>;

export const AT_REST: Angles = each(() => 0);

export function stepAngles(angles: Angles, speeds: Speeds, seconds: number): Angles {
  return each((name) => {
    const { turns } = data.movers[name] as { turns?: { revsPerSecond: number } };
    return (angles[name] + (turns?.revsPerSecond ?? 0) * speeds[name] * seconds * Math.PI * 2) % (Math.PI * 2);
  });
}

/** How far a machine trembles, in metres. A worn one shakes more, and a stopped one not at all. */
export const shakeMetres = (speed: number, wear: number): number => share(speed) * (data.shake.running + data.shake.worn * share(wear));

/** Which way a shaking machine is off its place at this moment, each way from -1 to 1. No two shake in step. */
export function jitter(seconds: number, which: number): [number, number, number] {
  const [x, y, z] = data.shake.hz.map((hz, i) => Math.sin(Math.PI * 2 * hz * seconds + which * 2.4 + i * 1.7));
  return [x!, y!, z!];
}

/** A motor's controller has power while the station has and its breaker is in. */
const driveLive = ({ stationPowered, motorBreakerTripped }: Readings, motor: Motor): boolean => stationPowered && !motorBreakerTripped[motor];

/** The lamp on a motor controller. It needs power, so in a blackout or with the breaker out it is dark whatever has tripped. */
export const overloadLit = (now: Readings, motor: Motor): boolean => driveLive(now, motor) && now.overloadTripped[motor];

/** What a drive's keypad reads. Percent is of top speed. */
export interface DriveReadout {
  state: 'run' | 'ready' | 'fault';
  /** Where its switch is, as the top of the screen says. */
  from: 'LOCAL' | 'REMOTE';
  percent: number;
  rpm: number;
  hz: number;
  amps: number;
  /** The current as the screen writes it: a small one to a tenth. */
  ampsText: string;
  torque: number;
  busVolts: number;
}

/** Below this many amps a keypad shows tenths. */
const SMALL_AMPS = 20;

/** What the keypad reads for the speed the plant has. Nothing at all on a dead one. */
export function driveReadout(now: Readings, motor: Motor): DriveReadout | undefined {
  if (!driveLive(now, motor)) return undefined;
  const speed = now.motorSpeed[motor];
  const { topRpm, topHz, busVolts } = data.drive;
  const { idleAmps, fullAmps, steadyTorque }: { idleAmps: number; fullAmps: number; steadyTorque?: number[] } = data.drive.motors[motor];
  const [low, high] = steadyTorque ?? [];
  const torque = speed === 0 ? 0 : low === undefined ? speed * speed : low + (high! - low) * speed;
  const drawn = speed > 0 ? idleAmps + (fullAmps - idleAmps) * torque : 0;
  const tenths = drawn > 0 && drawn < SMALL_AMPS;
  const amps = tenths ? Math.round(drawn * 10) / 10 : Math.round(drawn);
  return {
    state: now.overloadTripped[motor] ? 'fault' : speed > 0 ? 'run' : 'ready',
    from: now.inLocal[motor] ? 'LOCAL' : 'REMOTE',
    percent: Math.round(speed * 100),
    rpm: Math.round(speed * topRpm),
    hz: speed * topHz,
    amps,
    ampsText: tenths ? amps.toFixed(1) : String(amps),
    torque: Math.round(torque * 100),
    busVolts,
  };
}

/** The face of the oil pump's pressure gauge. */
export const OIL_FACE = units.boilerHouseDials.faces[units.boilerHouseDials.machines[data.needle.on as keyof typeof units.boilerHouseDials.machines]]!;

/** What that gauge should read, in psi: its normal pressure, or none. */
export const oilPsi = ({ running, diesel }: Readings): number => (running.oilPump && diesel > 0 ? OIL_FACE.reading : 0);

type Burner = 'burnerA' | 'burnerB';

/**
 * How brightly a burner's sight port glows, from 0 to 1: its own flame, or the
 * wood's, and the flame's color. seconds only moves the flicker on.
 */
export function portGlow({ running, fireLit, bedTemp }: Readings, burner: Burner, seconds: number): { light: number; color: readonly number[] } {
  const { color, wood, flicker, steadyBelowF, hz } = data.flame;
  // With no burner on, a flame in the furnace is the wood's, which lights both ports.
  if (!running[burner]) return { light: fireLit && !running.burnerA && !running.burnerB ? 1 : 0, color: wood };
  const cold = share((plant.woodLights - bedTemp) / steadyBelowF);
  const beat = burner === 'burnerA' ? 0 : 2.3;
  const wave = hz.reduce((sum, rate) => sum + Math.sin(Math.PI * 2 * rate * seconds + beat), 0) / hz.length;
  return { light: 1 - flicker * cold * (0.5 + 0.5 * wave), color };
}

/** How far round its scale a feed pump's discharge gauge stands, from 0 to 1. It needs no power. */
export const dischargeShare = (now: Readings, pump: 'feedPumpA' | 'feedPumpB'): number => share(now.dischargePressure[pump] / data.gauge.fullPressure);

export interface Smoke {
  /** Puffs a second from the stack. */
  perSecond: number;
  size: [number, number];
  color: [number, number, number];
  opacity: number;
}

/** What comes out of the stack. Without a fire there is nothing. */
export function smokeFrom({ fireLit, smoke }: Readings): Smoke {
  const { clean, thick, cleanBelow, thickAt } = data.smoke;
  const dark = share((smoke - cleanBelow) / (thickAt - cleanBelow));
  const between = (a: number, b: number) => a + (b - a) * dark;
  return {
    perSecond: fireLit ? between(clean.perSecond, thick.perSecond) : 0,
    size: [between(clean.size[0]!, thick.size[0]!), between(clean.size[1]!, thick.size[1]!)],
    color: [between(clean.color[0]!, thick.color[0]!), between(clean.color[1]!, thick.color[1]!), between(clean.color[2]!, thick.color[2]!)],
    opacity: between(clean.opacity, thick.opacity),
  };
}

export interface TownLight {
  /** Degrees clockwise from north. */
  bearing: number;
  /** Degrees up from level with the eye. */
  height: number;
}

/** Every light the town has, in the order they come on. It is the same town every time. */
export const TOWN: readonly TownLight[] = (() => {
  const { seed, lights, heights, rows, clusters } = data.town;
  let state = seed;
  const random = () => {
    const next = nextRandom(state);
    state = next.state;
    return next.value;
  };
  const [low, high] = heights as [number, number];
  return Array.from({ length: lights }, () => {
    let pick = random();
    const cluster = clusters.find((c) => (pick -= c.share) < 0) ?? clusters[0]!;
    // Thick in the middle of its part of town, and in streets one over another.
    const bearing = cluster.bearing + ((random() + random() - 1) * cluster.wide) / 2;
    const row = Math.floor(random() * random() * rows);
    return { bearing, height: low + ((row + random() * 0.35) / rows) * (high - low) };
  });
})();

/** How many lights are lit, and how brightly, from 0 to 1. None without power to the town. */
export function townLit({ townPower }: Readings): { lights: number; brightness: number } {
  if (townPower <= 0) return { lights: 0, brightness: 0 };
  const { lights, leastLit, leastBright } = data.town;
  const got = share(townPower / (1 - plant.stationUse));
  return { lights: Math.round(leastLit + (lights - leastLit) * got), brightness: leastBright + (1 - leastBright) * got };
}
