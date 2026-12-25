import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublicAddress } from '../server/outbound.ts';

test('deprecated 6to4 relay anycast addresses are not treated as public targets', () => {
  for (const ip of ['192.88.99.0', '192.88.99.1', '192.88.99.255']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  assert.equal(isPublicAddress('192.88.100.1'), true);
  assert.equal(isPublicAddress('93.184.216.34'), true);
});
