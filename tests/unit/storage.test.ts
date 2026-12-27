import { expect, test } from 'vitest';
import { type Backend, browserBackend, loadSave, writeSave } from '../../src/storage/storage.ts';

function fakeBackend(initial: string | null): Backend {
  let value = initial;
  return {
    get: async () => value,
    set: async (_key, next) => {
      value = next;
    },
  };
}

test('a save comes back as it was written', async () => {
  const backend = fakeBackend(null);
  await writeSave(backend, { bestNight: 3 });
  expect(await loadSave(backend)).toEqual({ version: 1, bestNight: 3 });
});

test('missing, damaged and unknown saves load as no save', async () => {
  for (const text of [null, 'not json', 'null', '{"version":99,"bestNight":3}', '{"version":1}']) {
    expect(await loadSave(fakeBackend(text))).toBeNull();
  }
});

test('saving works when browser storage is missing', async () => {
  const backend = browserBackend();
  await writeSave(backend, { bestNight: 2 });
  expect(await loadSave(backend)).toEqual({ version: 1, bestNight: 2 });
});
