// The one sum both door layouts are checked with.
export type Rect = [left: number, bottom: number, wide: number, tall: number];

/** The space between two rectangles, or less than none if they overlap. */
export const apart = ([ax, ay, aw, ah]: Rect, [bx, by, bw, bh]: Rect): number => Math.max(bx - ax - aw, ax - bx - bw, by - ay - ah, ay - by - bh);
