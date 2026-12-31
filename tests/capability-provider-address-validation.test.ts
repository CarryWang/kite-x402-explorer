import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentCapabilityRegistry,
  normalizeAddress,
  type CapabilityRegistrationInput,
} from '../src/lib/agent-capability-registry.js';

const provider = '0x1111111111111111111111111111111111111111';
const zeroAddress = '0x0000000000000000000000000000000000000000';

const input: CapabilityRegistrationInput = {
  provider,
  name: 'Address Validation Tool',
  version: '1.0.0',
  category: 'llm-inference',
  toolSchema: {
    name: 'address_tool',
    description: 'Fixture for provider address and status validation',
    parameters: [],
  },
  costPerCallUsd: 0.001,
  avgLatencyMs: 100,
  reputationScore: 80,
};

test('normalizeAddress rejects the zero address and non-string values', () => {
  assert.equal(normalizeAddress(' 0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA '), `0x${'a'.repeat(40)}`);
  assert.throws(() => normalizeAddress(zeroAddress), /Invalid Ethereum address/);
  assert.throws(() => normalizeAddress('0X0000000000000000000000000000000000000000'), /Invalid Ethereum address/);
  assert.throws(() => normalizeAddress(undefined as unknown as string), /Invalid Ethereum address/);
});

test('registerCapability rejects a zero provider address before verification', () => {
  let verified = false;
  const registry = new AgentCapabilityRegistry(() => {
    verified = true;
    return true;
  });

  assert.throws(
    () => registry.registerCapability({ ...input, provider: zeroAddress }),
    /Invalid Ethereum address/,
  );
  assert.equal(verified, false);
  assert.equal(registry.listCapabilities().length, 0);
  assert.throws(() => registry.listCapabilities(zeroAddress), /Invalid Ethereum address/);
});

test('updateCapabilityStatus rejects non-boolean status values without mutating the capability', () => {
  const registry = new AgentCapabilityRegistry(() => true);
  const capability = registry.registerCapability(input);

  assert.throws(
    () => registry.updateCapabilityStatus(capability.capabilityId, 'false' as unknown as boolean),
    /Capability active status must be a boolean/,
  );
  assert.equal(registry.getCapability(capability.capabilityId)?.active, true);
  assert.equal(registry.updateCapabilityStatus(capability.capabilityId, false), true);
  assert.equal(registry.getCapability(capability.capabilityId)?.active, false);
});
