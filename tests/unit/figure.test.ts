import { expect, test } from 'vitest';
import people from '../../src/data/people.json' with { type: 'json' };
import { buildFigure } from '../../src/world/figure.ts';

test('every look builds a standing person cheap enough for a phone', () => {
  for (const look of Object.values(people.looks)) {
    const { geometry, bones } = buildFigure(look);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(min.y).toBeCloseTo(0);
    expect(max.y).toBeGreaterThan(1.7);
    expect(max.y).toBeLessThan(1.85);
    expect(geometry.getAttribute('position').count / 3).toBeLessThan(1500);
    expect(bones.filter((b) => b.parent === null)).toHaveLength(1);
  }
});
