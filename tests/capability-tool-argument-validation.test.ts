import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentCapabilityRegistry,
  type ParameterType,
  type ToolParameter,
} from '../src/lib/agent-capability-registry.js';

const provider = `0x${'11'.repeat(20)}` as const;

function registryWithParameters(parameters: ToolParameter[]) {
  const registry = new AgentCapabilityRegistry(() => true);
  const capability = registry.registerCapability({
    provider,
    name: `Tool-${parameters.map((parameter) => parameter.name).join('-')}`,
    version: '1.0.0',
    category: 'llm-inference',
    toolSchema: { name: 'run', description: 'Run the tool', parameters },
    costPerCallUsd: 0.001,
    avgLatencyMs: 100,
    reputationScore: 80,
  });
  return { registry, capability };
}

test('optional tool parameters reject explicit null instead of treating it as absent', () => {
  const types: ParameterType[] = ['string', 'number', 'boolean', 'object', 'array'];
  const parameters = types.map((type, index): ToolParameter => ({
    name: `arg${index}`,
    type,
    description: `Optional ${type} argument`,
  }));
  const { registry, capability } = registryWithParameters(parameters);
  const args = Object.fromEntries(parameters.map((parameter) => [parameter.name, null]));

  const result = registry.validateToolInvocationArgs(capability.capabilityId, args);

  assert.equal(result.valid, false);
  assert.equal(result.errors.length, types.length);
  const nullErrors = {
    string: 'must be a string',
    number: 'must be a finite number',
    boolean: 'must be a boolean',
    object: 'must be an object',
    array: 'must be an array',
  };
  for (const type of types) {
    assert.ok(result.errors.some((error) => error.includes(nullErrors[type])), `null should fail ${type}`);
  }
});

test('required tool parameters cannot be satisfied by inherited Object.prototype properties', () => {
  const { registry, capability } = registryWithParameters([
    { name: '__proto__', type: 'object', description: 'Object argument', required: true },
    { name: 'toString', type: 'string', description: 'String argument', required: true },
  ]);

  const result = registry.validateToolInvocationArgs(capability.capabilityId, {});

  assert.equal(result.valid, false);
  assert.deepEqual(result.errors, [
    "Missing required parameter: '__proto__'",
    "Missing required parameter: 'toString'",
  ]);
});

test('own properties still satisfy required tool parameters', () => {
  const { registry, capability } = registryWithParameters([
    { name: 'payload', type: 'object', description: 'Object argument', required: true },
  ]);

  assert.deepEqual(
    registry.validateToolInvocationArgs(capability.capabilityId, { payload: {} }),
    { valid: true, errors: [] },
  );
  assert.deepEqual(
    registry.validateToolInvocationArgs(capability.capabilityId, { payload: 'not-an-object' }),
    { valid: false, errors: ["Parameter 'payload' must be an object"] },
  );
  assert.deepEqual(
    registry.validateToolInvocationArgs(capability.capabilityId, { payload: null }),
    { valid: false, errors: ["Parameter 'payload' must be an object"] },
  );
});
