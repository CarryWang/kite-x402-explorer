import assert from 'node:assert/strict';
import test from 'node:test';
import { baseUrlProblem } from '../src/lib/base-url.ts';
import { validateSubmission } from '../src/lib/registry-submission.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';

// baseUrlProblem exists so a manifest the builder calls valid can actually be
// called by Kite Passport from its own servers. Port 0 is reserved and can
// never accept a connection, and a single-label hostname only resolves on
// the author's own network (search domains / intranet DNS), yet both passed.
test('base URL rejects port 0, which no server can listen on', () => {
  for (const url of ['https://api.example.com:0', 'https://8.8.8.8:0', 'https://[2606:4700::1111]:0']) {
    assert.match(baseUrlProblem(url) ?? '', /https origin only/, url);
  }
  // Real ports, including the explicit default, stay valid.
  for (const url of ['https://api.example.com:443', 'https://api.example.com:8443', 'https://api.example.com:1']) {
    assert.equal(baseUrlProblem(url), null, url);
  }
});

test('base URL rejects single-label hostnames that only resolve locally', () => {
  for (const url of ['https://intranet', 'https://my-server:8443', 'https://intranet.', 'https://com']) {
    assert.match(baseUrlProblem(url) ?? '', /public host/, url);
  }
  // Fully qualified names (trailing dot included), IPv4 and IPv6 stay valid.
  for (const url of ['https://api.example.com', 'https://api.example.com.', 'https://8.8.8.8', 'https://[2606:4700::1111]']) {
    assert.equal(baseUrlProblem(url), null, url);
  }
});

test('an unreachable base_url blocks the submission hand-off', () => {
  for (const base_url of ['https://api.example.com:0', 'https://intranet']) {
    const submission = validateSubmission({ ...INITIAL_SERVICES[0], status: 'testnet', network: 'eip155:2368', base_url });
    assert.equal(submission.valid, false, base_url);
    assert.deepEqual(submission.errors.map((e) => e.path), ['/base_url'], base_url);
  }
});
