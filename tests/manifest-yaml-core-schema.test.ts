import assert from 'node:assert/strict';
import test from 'node:test';
import { dumpManifestToYaml, parseAndValidateManifest } from '../src/services/manifest-loader.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';

// A valid manifest as YAML, so each test changes only the part it is about.
const base = dumpManifestToYaml(INITIAL_SERVICES[0]);

test('the base manifest is valid', () => {
  assert.equal(parseAndValidateManifest(base).success, true);
});

test('a `<<` merge key is rejected, as the registry CI rejects it', () => {
  // The registry CI parses with the `yaml` package (YAML 1.2 core): `<<` stays a
  // literal key and fails additionalProperties. js-yaml's default schema merged it
  // and reported the manifest as valid.
  // Second endpoint reuses the first one's fields through an anchor; no other change.
  const yamlText = base.replace(/^endpoints:\n((?: {2}.*\n)+)/m, (_all, items: string) => {
    const [first, ...rest] = items.split(/^(?=  - )/m);
    const anchored = first.replace(/^ {2}- /, '  - &first\n    ');
    return `endpoints:\n${anchored}  - <<: *first\n    path: /v1/merged-copy\n${rest.join('')}`;
  });
  assert.match(yamlText, /<<: \*first/);
  const result = parseAndValidateManifest(yamlText);
  assert.equal(result.success, false);
  const paths = (result.validation?.errors ?? []).map((e) => `${e.path} ${e.message}`).join('; ');
  assert.match(paths, /\/endpoints\/1 must NOT have additional properties/);
});

test('an empty `<<` merge key is rejected too', () => {
  const yamlText = base.replace(
    /^endpoints:\n  - /m,
    'endpoints:\n  - <<: {}\n    '
  );
  assert.notEqual(yamlText, base);
  const result = parseAndValidateManifest(yamlText);
  assert.equal(result.success, false);
});

test('an unquoted date in example_request stays the string the CI sees', () => {
  const yamlText = base.replace(
    /^(\s+)query:\n/m,
    (line, indent: string) => `${line}${indent}  start_date: 2026-12-01\n`
  );
  assert.notEqual(yamlText, base);
  const result = parseAndValidateManifest(yamlText);
  assert.equal(result.success, true, result.error);
  const query = result.manifest!.endpoints[0].example_request!.query as Record<string, unknown>;
  assert.equal(query.start_date, '2026-12-01');
  // What the probe and snippets would serialize.
  assert.equal(JSON.stringify(query.start_date), '"2026-12-01"');
});

test('ordinary YAML scalars still parse the same way', () => {
  const result = parseAndValidateManifest(base);
  assert.deepEqual(result.manifest, INITIAL_SERVICES[0]);
});
