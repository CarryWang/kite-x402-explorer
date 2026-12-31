import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedServiceName, withLinkedService } from '../src/lib/service-link.ts';

test('a link names a service with the registry name rule', () => {
  assert.equal(linkedServiceName('?service=open-meteo-weather'), 'open-meteo-weather');
  assert.equal(linkedServiceName('?q=1&service=ai-code-auditor'), 'ai-code-auditor');
  for (const search of ['', '?service=', '?service=Open-Meteo', '?service=-lead', '?service=a', '?service=../x', `?service=${'a'.repeat(65)}`]) {
    assert.equal(linkedServiceName(search), null, search);
  }
});

test('setting and clearing the parameter keeps the rest of the address', () => {
  assert.equal(withLinkedService('https://x.example/?q=1#top', 'evm-security-scan'), 'https://x.example/?q=1&service=evm-security-scan#top');
  assert.equal(withLinkedService('https://x.example/?service=old&q=1', 'new-one'), 'https://x.example/?service=new-one&q=1');
  assert.equal(withLinkedService('https://x.example/?service=old', null), 'https://x.example/');
  assert.equal(withLinkedService('https://x.example/', null), 'https://x.example/');
});
