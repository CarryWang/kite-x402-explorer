import assert from 'node:assert/strict';
import test from 'node:test';
import { dumpManifestToYaml, parseAndValidateManifest } from '../src/services/manifest-loader.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';

const draftManifest = INITIAL_SERVICES.find((service) => service.status === 'draft') ?? INITIAL_SERVICES[0];
const base = dumpManifestToYaml(draftManifest);

test('a cyclic YAML alias is rejected instead of returning a manifest that cannot be serialized', () => {
  const cyclic = base.replace(
    /example_request:\n      body:\n(?:        .*\n)+/,
    'example_request:\n      query: &loop\n        self: *loop\n',
  );
  assert.notEqual(cyclic, base);
  const result = parseAndValidateManifest(cyclic);
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /cyclic/i);
});

test('a shared but acyclic alias still validates and serializes as JSON', () => {
  const shared = base.replace(
    /example_request:\n      body:\n(?:        .*\n)+/,
    'example_request:\n      query:\n        first: &value\n          q: kite\n        second: *value\n',
  );
  assert.notEqual(shared, base);
  const result = parseAndValidateManifest(shared);
  assert.equal(result.success, true, result.error);
  assert.doesNotThrow(() => JSON.stringify(result.manifest));
});
