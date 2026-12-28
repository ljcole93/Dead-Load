// Makes the noise. A few loops are built in code once, and after that only
// turned up and down. If the device can't, the game plays on in silence.
import data from '../data/sounds.json' with { type: 'json' };
import type { Alarms } from '../sim/alarms.ts';
import { nextRandom } from '../sim/rng.ts';
import type { Readings } from '../sim/plant.ts';
import { type Mix, type Point, type Spins, VOICES, type VoiceName, mixAt, spinsNow, stepSpins } from './soundMix.ts';

interface Recipe {
  tones?: number[][];
  hiss?: { amount: number; from: number; to: number };
  throb?: { hz: number; depth: number };
  beeps?: number[][];
}

/** The share of each new sample that a simple filter at this pitch lets move it. */
const follows = (hz: number, rate: number): number => 1 - Math.exp((-2 * Math.PI * hz) / rate);

/** One loop of a voice, which joins up with itself and peaks at 1. */
export function loopOf(name: VoiceName, rate: number): Float32Array<ArrayBuffer> {
  const { tones = [], hiss, throb, beeps = [] }: Recipe = data.voices[name];
  const out = new Float32Array(Math.round(data.loopSeconds * rate));
  for (const [hz, amount] of tones) {
    for (let i = 0; i < out.length; i++) out[i]! += amount! * Math.sin((2 * Math.PI * hz! * i) / rate);
  }
  if (hiss) {
    const noise = new Float32Array(out.length);
    let state = VOICES.indexOf(name) + 1;
    for (let i = 0; i < noise.length; i++) {
      const next = nextRandom(state);
      state = next.state;
      noise[i] = next.value * 2 - 1;
    }
    const [under, over] = [follows(hiss.from, rate), follows(hiss.to, rate)];
    let low = 0;
    let slow = 0;
    // Twice round, so that the filters are already going where the loop joins.
    for (let i = 0; i < out.length * 2; i++) {
      low += over * (noise[i % out.length]! - low);
      slow += under * (low - slow);
      if (i >= out.length) out[i - out.length]! += hiss.amount * (low - slow);
    }
  }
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
  const peak = out.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  return out.map((v) => v / peak);
}

export interface Voices {
  /** The Sound slider. */
  turn(volume: number): void;
  /** Moves towards this mix. Cheap when nothing has changed. */
  set(mix: Mix): void;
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

/** A looping source, a filter for the walls and a volume for each voice, made once. */
export function makeVoices(ctx: BaseAudioContext): Voices {
  const { level, walls } = data.smoothSeconds;
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const voices = VOICES.map((name) => {
    const source = ctx.createBufferSource();
    const samples = loopOf(name, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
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
  };
}

export interface Sound {
  /** Call once a frame. */
  update(now: Readings, alarms: Alarms, ear: Point, volume: number, seconds: number): void;
  /** For the screenshot command: whether it is playing. */
  state(): AudioContextState | 'none';
}

/** The game's sound. It starts on the first touch, and rests while the app is away. */
export function createSound(): Sound {
  let ctx: AudioContext | undefined;
  let voices: Voices | undefined;
  let spins: Spins | undefined;
  let failed = false;
  const run = (act: (c: AudioContext) => Promise<void>): void => {
    // A phone may refuse, and the next touch asks again.
    if (ctx) act(ctx).catch(() => {});
  };
  const wake = (): void => {
    if (failed || document.hidden) return;
    try {
      if (!ctx) {
        ctx = new AudioContext();
        voices = makeVoices(ctx);
      }
      if (ctx.state !== 'running') run((c) => c.resume());
    } catch (error) {
      failed = true;
      console.warn('No sound', error);
    }
  };
  // Phones count a touch when the finger lifts, and a mouse when it goes down.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(type, wake, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) run((c) => c.suspend());
    // If the phone won't have it back yet, the next touch will.
    else if (ctx) wake();
  });
  return {
    update(now, alarms, ear, volume, seconds) {
      spins = spins ? stepSpins(spins, now, seconds) : spinsNow(now);
      voices?.turn(volume);
      voices?.set(mixAt(spins, now, alarms, ear));
    },
    state: () => ctx?.state ?? 'none',
  };
}
