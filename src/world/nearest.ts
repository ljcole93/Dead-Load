// Picks the few that are close enough to be worth drawing in full. The rest of a
// crowd is drawn more cheaply.

/**
 * Marks up to `count` of the nearest within reach. One already marked counts as
 * `slack` nearer, so that two at about the same distance don't take turns.
 */
export function nearest(away: readonly number[], marked: readonly boolean[], count: number, within: number, slack: number): boolean[] {
  const counted = away.map((far, i) => far - (marked[i] ? slack : 0));
  const chosen = new Set(
    counted
      .map((far, i) => ({ far, i }))
      .filter(({ far }) => far <= within)
      .sort((a, b) => a.far - b.far)
      .slice(0, count)
      .map(({ i }) => i),
  );
  return away.map((_, i) => chosen.has(i));
}
