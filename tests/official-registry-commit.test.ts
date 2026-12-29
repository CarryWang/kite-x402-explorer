import assert from 'node:assert/strict';
import test from 'node:test';
import { OfficialRegistry } from '../server/official-registry.ts';

test('OfficialRegistry rejects an empty pinned commit instead of tracking main', () => {
  for (const commit of ['', ' ', 'main', 'a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40)]) {
    assert.throws(
      () => new OfficialRegistry({ commit }),
      /REGISTRY_COMMIT must be a full Git commit SHA/,
      JSON.stringify(commit),
    );
  }
});

test('OfficialRegistry accepts an omitted commit and a full pinned commit', () => {
  assert.doesNotThrow(() => new OfficialRegistry({}));
  assert.doesNotThrow(() => new OfficialRegistry({ commit: 'A'.repeat(40) }));
});
