// Draws fewer pixels when frames run slow, so the frame rate holds up.
import tune from '../data/resolution.json' with { type: 'json' };

export interface Resolution {
  /** Part of the full width and height drawn, from minScale to 1. */
  scale: number;
  /** The window being measured. */
  seconds: number;
  frames: number;
  /** Seconds of quick frames in a row, and how many it takes to try more pixels. */
  quick: number;
  wait: number;
  /** Set straight after a rise, to notice one that was too much. */
  risen: boolean;
  /** The frame rate just before the last drop, to see whether it helped. */
  dropped: number;
  /** A frame rate that fewer pixels could not improve, as when the browser caps it. */
  capped: number;
}

export const FULL_RESOLUTION: Resolution = { scale: 1, seconds: 0, frames: 0, quick: 0, wait: tune.raiseAfterSeconds, risen: false, dropped: 0, capped: 0 };

/** Call once a frame with the time the frame took. */
export function stepResolution(now: Resolution, frameSeconds: number): Resolution {
  // A very long gap is the app being left, not slow drawing.
  if (frameSeconds > tune.ignoreFrameSeconds) return { ...now, seconds: 0, frames: 0 };
  const seconds = now.seconds + frameSeconds;
  const frames = now.frames + 1;
  if (seconds < tune.windowSeconds) return { ...now, seconds, frames };

  const fps = frames / seconds;
  const next = { ...now, seconds: 0, frames: 0, risen: false, dropped: 0 };
  // Fewer pixels gained nothing and the target is met, so give them back.
  if (now.dropped > 0 && fps >= tune.leastFps && fps < now.dropped * tune.helpedBy) {
    return { ...next, quick: 0, capped: fps, scale: rounded(Math.min(1, now.scale + tune.step)) };
  }
  const slow = now.capped > 0 ? Math.min(tune.dropBelowFps, now.capped / tune.helpedBy) : tune.dropBelowFps;
  if (fps < slow) {
    // Don't keep trying a size that has just proved too much.
    const wait = now.risen ? Math.min(now.wait * 2, tune.raiseWaitLimitSeconds) : now.wait;
    const scale = rounded(Math.max(tune.minScale, now.scale - tune.step));
    return { ...next, wait, quick: 0, scale, dropped: scale < now.scale ? fps : 0 };
  }
  if (fps < tune.raiseAboveFps || now.scale >= 1) return { ...next, quick: 0 };
  const quick = now.quick + seconds;
  if (quick < now.wait) return { ...next, quick };
  return { ...next, quick: 0, risen: true, scale: rounded(Math.min(1, now.scale + tune.step)) };
}

const rounded = (scale: number) => Math.round(scale * 100) / 100;
