// Makes the noise. A few loops are built in code once, and after that only
// turned up and down. If the device can't, the game plays on in silence.
import data from '../data/sounds.json' with { type: 'json' };
import type { Alarms } from '../sim/alarms.ts';
import { nextRandom } from '../sim/rng.ts';
import type { Readings } from '../sim/plant.ts';
import { type Mix, type Point, SHOTS, type Shot, type ShotName, type Spins, VOICES, type VoiceName, mixAt, shotsAt, spinsNow, stepSpins } from './soundMix.ts';

interface Recipe {
  tones?: number[][];
  hiss?: { amount: number; from: number; to: number };
  throb?: { hz: number; depth: number };
  beeps?: number[][];
}

/** The share of each new sample that a simple filter at this pitch lets move it. */
const follows = (hz: number, rate: number): number => 1 - Math.exp((-2 * Math.PI * hz) / rate);

/** Noise between two pitches, the same for the same seed. twice runs the filters round once first, so that they are already going where a loop joins. */
function hissInto(out: Float32Array, { amount, from, to }: NonNullable<Recipe['hiss']>, rate: number, seed: number, twice: boolean): void {
  const noise = new Float32Array(out.length);
  let state = seed;
  for (let i = 0; i < noise.length; i++) {
    const next = nextRandom(state);
    state = next.state;
    noise[i] = next.value * 2 - 1;
  }
  const [under, over] = [follows(from, rate), follows(to, rate)];
  let low = 0;
  let slow = 0;
  for (let i = 0; i < out.length * (twice ? 2 : 1); i++) {
    low += over * (noise[i % out.length]! - low);
    slow += under * (low - slow);
    if (!twice || i >= out.length) out[i % out.length]! += amount * (low - slow);
  }
}

function addTones(out: Float32Array, tones: number[][], rate: number): void {
  for (const [hz, amount] of tones) {
    for (let i = 0; i < out.length; i++) out[i]! += amount! * Math.sin((2 * Math.PI * hz! * i) / rate);
  }
}

const peaked = (out: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> => {
  const peak = out.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  return out.map((v) => v / peak);
};

/** One loop of a voice, which joins up with itself and peaks at 1. */
export function loopOf(name: VoiceName, rate: number): Float32Array<ArrayBuffer> {
  const { tones = [], hiss, throb, beeps = [] }: Recipe = data.voices[name];
  const out = new Float32Array(Math.round(data.loopSeconds * rate));
  addTones(out, tones, rate);
  if (hiss) hissInto(out, hiss, rate, VOICES.indexOf(name) + 1, true);
  if (throb) {
    for (let i = 0; i < out.length; i++) out[i]! *= 1 - throb.depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * throb.hz * i) / rate));
  }
  for (const [at, seconds, hz] of beeps) {
    const long = Math.round(seconds! * rate);
    for (let i = 0; i < long; i++) {
      // Eased in and out, so that it doesn't click.
      const ease = Math.min(1, i / (0.02 * rate), (long - i) / (0.02 * rate));
      out[Math.round(at! * rate) + i]! += ease * Math.sin((2 * Math.PI * hz! * i) / rate);
    }
  }
  return peaked(out);
}

/** A sound heard once, which starts and ends in silence and peaks at 1. */
export function shotOf(name: ShotName, rate: number): Float32Array<ArrayBuffer> {
  const { seconds, attack, halfLife, tones, hiss } = data.shots[name];
  const out = new Float32Array(Math.round(seconds * rate));
  addTones(out, tones, rate);
  hissInto(out, hiss, rate, SHOTS.indexOf(name) + 101, false);
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    out[i]! *= Math.min(1, t / attack, (seconds - t) / 0.05) * 0.5 ** (t / halfLife);
  }
  return peaked(out);
}

export interface Voices {
  /** The Sound slider. */
  turn(volume: number): void;
  /** Moves towards this mix. Cheap when nothing has changed. */
  set(mix: Mix): void;
  /** Plays a sound once. */
  play(shot: Shot): void;
}

/** Sets a control, only when it has changed. */
function control(ctx: BaseAudioContext, param: AudioParam, seconds: number): (to: number) => void {
  let last = param.value;
  return (to) => {
    // Small changes are let be, but silence is always reached.
    if (to === last || (Math.abs(to - last) < 0.002 * Math.max(1, last) && to !== 0)) return;
    last = to;
    param.setTargetAtTime(to, ctx.currentTime, seconds);
  };
}

export type Loops = Record<VoiceName, Float32Array<ArrayBuffer>>;

/** Every loop at once, which is slow. The game builds them one at a time instead. */
export const allLoops = (): Loops => Object.fromEntries(VOICES.map((name) => [name, loopOf(name, data.loopRate)])) as Loops;

/** A looping source, a filter for the walls and a volume for each voice, made once. */
export function makeVoices(ctx: BaseAudioContext, loops: Loops): Voices {
  const { level, walls } = data.smoothSeconds;
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const shots = new Map<ShotName, AudioBuffer>(
    SHOTS.map((name) => {
      const samples = shotOf(name, data.loopRate);
      const buffer = ctx.createBuffer(1, samples.length, data.loopRate);
      buffer.copyToChannel(samples, 0);
      return [name, buffer];
    }),
  );
  const voices = VOICES.map((name) => {
    const source = ctx.createBufferSource();
    const samples = loops[name];
    // Made at our own rate, which the device's need not match.
    const buffer = ctx.createBuffer(1, samples.length, data.loopRate);
    buffer.copyToChannel(samples, 0);
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = -3; // In decibels. This is as flat as it goes.
    filter.frequency.value = data.openHz;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master);
    source.start();
    return {
      name,
      gain: control(ctx, gain.gain, level),
      pitch: control(ctx, source.playbackRate, level),
      cutoff: control(ctx, filter.frequency, walls),
    };
  });
  return {
    turn: control(ctx, master.gain, level),
    set(mix) {
      for (const voice of voices) {
        voice.gain(mix[voice.name].gain);
        voice.pitch(mix[voice.name].pitch);
        voice.cutoff(mix[voice.name].cutoff);
      }
    },
    play({ name, gain, cutoff }) {
      const source = ctx.createBufferSource();
      source.buffer = shots.get(name)!;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = -3;
      filter.frequency.value = cutoff;
      const volume = ctx.createGain();
      volume.gain.value = gain;
      source.connect(filter).connect(volume).connect(master);
      source.start();
    },
  };
}

export interface Sound {
  /** Does the next piece of building. Call once a frame behind the loading screen, until it returns true. */
  prepare(): boolean;
  /** Call once a frame. */
  update(now: Readings, alarms: Alarms, ear: Point, volume: number, seconds: number): void;
  /** For the screenshot command: whether it is playing. */
  state(): AudioContextState | 'none';
}

/** The game's sound. It is heard from the first touch, and rests while the app is away. */
export function createSound(): Sound {
  let ctx: AudioContext | undefined;
  let voices: Voices | undefined;
  let spins: Spins | undefined;
  let last: Readings | undefined;
  let failed = false;
  const loops: Partial<Loops> = {};
  let built = false;
  let touched = false;
  const giveUp = (error: unknown): void => {
    failed = true;
    console.warn('No sound', error);
  };
  /** Once there is both somewhere to play them and something to play. */
  const connect = (): void => {
    if (ctx && built && !voices) voices = makeVoices(ctx, loops as Loops);
  };
  // A loop at a time, then the device's side of it, which is slow to make the
  // first time. So the first touch has next to nothing left to do.
  const prepare = (): boolean => {
    if (failed || voices) return true;
    try {
      const next = VOICES.find((name) => !loops[name]);
      if (next) {
        loops[next] = loopOf(next, data.loopRate);
        built = VOICES.every((name) => loops[name]);
        return false;
      }
      if (!ctx) {
        ctx = new AudioContext();
        // Held until the player touches, on a device that would not hold it itself.
        run((c) => c.suspend());
      }
      connect();
    } catch (error) {
      giveUp(error);
    }
    return true;
  };
  const run = (act: (c: AudioContext) => Promise<void>): void => {
    // A phone may refuse, and the next touch asks again.
    if (ctx) act(ctx).catch(() => {});
  };
  const wake = (): void => {
    if (failed || document.hidden) return;
    touched = true;
    try {
      ctx ??= new AudioContext();
      connect();
      if (ctx.state !== 'running') run((c) => c.resume());
    } catch (error) {
      giveUp(error);
    }
  };
  // Phones count a touch when the finger lifts, and a mouse when it goes down.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(type, wake, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) run((c) => c.suspend());
    // If the phone won't have it back yet, the next touch will.
    else if (touched) wake();
  });
  return {
    prepare,
    update(now, alarms, ear, volume, seconds) {
      // With no loading screen, the loops are built in the first few frames.
      prepare();
      spins = spins ? stepSpins(spins, now, seconds) : spinsNow(now);
      voices?.turn(volume);
      voices?.set(mixAt(spins, now, alarms, ear));
      // Not while the device holds the sound back, or they would all be heard at once later.
      if (last && ctx?.state === 'running') for (const shot of shotsAt(last, now, ear)) voices?.play(shot);
      last = now;
    },
    state: () => ctx?.state ?? 'none',
  };
}
