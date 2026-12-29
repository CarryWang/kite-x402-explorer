import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentCapabilityRegistry,
  type CapabilityRegistrationInput,
} from '../src/lib/agent-capability-registry.ts';

const provider = '0x1111111111111111111111111111111111111111';

const input: CapabilityRegistrationInput = {
  provider,
  name: 'Summarizer Pro',
  version: '1.0.0',
  category: 'llm-inference',
  toolSchema: {
    name: 'summarize',
    description: 'Summarize text',
    parameters: [{ name: 'content', type: 'string', description: 'Source text', required: true }],
  },
  costPerCallUsd: 0.002,
  avgLatencyMs: 450,
  reputationScore: 92,
};

test('capability registration requires the verifier to return literal true', () => {
  for (const result of [1, 'yes', {}, Promise.resolve(true)]) {
    const registry = new AgentCapabilityRegistry(
      (() => result) as unknown as (candidate: CapabilityRegistrationInput) => boolean,
    );
    assert.throws(
      () => registry.registerCapability(input),
      /verification failed/i,
      `expected truthy result ${String(result)} to be rejected`,
    );
    assert.equal(registry.listCapabilities().length, 0);
  }

  for (const result of [false, undefined]) {
    const registry = new AgentCapabilityRegistry(
      (() => result) as unknown as (candidate: CapabilityRegistrationInput) => boolean,
    );
    assert.throws(() => registry.registerCapability(input), /verification failed/i);
    assert.equal(registry.listCapabilities().length, 0);
  }
});

test('capability registration still succeeds when the verifier returns true', () => {
  const registry = new AgentCapabilityRegistry(() => true);
  const capability = registry.registerCapability(input);
  assert.equal(capability.name, 'Summarizer Pro');
  assert.equal(registry.listCapabilities().length, 1);
});
