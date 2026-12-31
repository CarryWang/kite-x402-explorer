import { createHash } from 'node:crypto';

export type CapabilityCategory =
  | 'llm-inference'
  | 'code-execution'
  | 'data-oracle'
  | 'vector-embedding'
  | 'web-search';

export type ParameterType = 'string' | 'number' | 'boolean' | 'object' | 'array';

export interface ToolParameter {
  name: string;
  type: ParameterType;
  description: string;
  required?: boolean;
  enum?: string[];
  default?: unknown;
}

export interface ToolFunctionSchema {
  name: string;
  description: string;
  parameters: ToolParameter[];
  returnType?: string;
}

export interface AgentCapability {
  capabilityId: string;
  provider: `0x${string}`;
  name: string;
  version: string;
  category: CapabilityCategory;
  toolSchema: ToolFunctionSchema;
  costPerCallUsd: number;
  avgLatencyMs: number;
  reputationScore: number; // 0 to 100
  active: boolean;
  registeredAt: number;
  hash: string;
}

export interface CapabilityRegistrationInput {
  provider: string;
  name: string;
  version: string;
  category: CapabilityCategory;
  toolSchema: ToolFunctionSchema;
  costPerCallUsd: number;
  avgLatencyMs: number;
  reputationScore: number;
}

export interface CapabilityQuery {
  category?: CapabilityCategory;
  maxCostUsd?: number;
  maxLatencyMs?: number;
  minReputation?: number;
  keyword?: string;
  limit?: number;
}

export interface ParetoEvaluation {
  capability: AgentCapability;
  score: number;
  normalizedCostScore: number;
  normalizedLatencyScore: number;
  reputationScore: number;
}

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

export function normalizeAddress(address: string): `0x${string}` {
  if (typeof address !== 'string') {
    throw new Error(`Invalid Ethereum address format: ${String(address)}`);
  }
  const trimmed = address.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(trimmed) || ZERO_ADDRESS_PATTERN.test(trimmed)) {
    throw new Error(`Invalid Ethereum address format: ${address}`);
  }
  return trimmed as `0x${string}`;
}

const CAPABILITY_CATEGORIES: readonly CapabilityCategory[] = [
  'llm-inference',
  'code-execution',
  'data-oracle',
  'vector-embedding',
  'web-search',
];

function isCapabilityCategory(value: unknown): value is CapabilityCategory {
  return typeof value === 'string' && (CAPABILITY_CATEGORIES as readonly string[]).includes(value);
}

export function validateToolSchema(schema: ToolFunctionSchema): void {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error('ToolFunctionSchema must be an object');
  }
  if (typeof schema.name !== 'string' || schema.name.trim().length === 0) {
    throw new Error('ToolFunctionSchema name cannot be empty');
  }
  if (typeof schema.description !== 'string') {
    throw new Error('ToolFunctionSchema description must be a string');
  }
  if (!Array.isArray(schema.parameters)) {
    throw new Error('ToolFunctionSchema parameters must be an array');
  }
  const parameterNames = new Set<string>();
  for (const param of schema.parameters) {
    if (!param || typeof param !== 'object' || Array.isArray(param)) {
      throw new Error('ToolParameter must be an object');
    }
    if (typeof param.name !== 'string' || param.name.trim().length === 0) {
      throw new Error('ToolParameter name cannot be empty');
    }
    if (parameterNames.has(param.name)) {
      throw new Error(`Duplicate parameter name: ${param.name}`);
    }
    parameterNames.add(param.name);
    const validTypes: ParameterType[] = ['string', 'number', 'boolean', 'object', 'array'];
    if (!validTypes.includes(param.type)) {
      throw new Error(`Invalid parameter type: ${param.type}`);
    }
    if (param.required !== undefined && typeof param.required !== 'boolean') {
      throw new Error(`ToolParameter required must be a boolean: ${param.name}`);
    }
    if (param.enum !== undefined) {
      if (
        !Array.isArray(param.enum) ||
        param.enum.length === 0 ||
        param.enum.some((value) => typeof value !== 'string') ||
        new Set(param.enum).size !== param.enum.length
      ) {
        throw new Error(`ToolParameter enum must be a non-empty array of unique strings: ${param.name}`);
      }
      if (param.type !== 'string') {
        throw new Error(`ToolParameter enum is only supported for string parameters: ${param.name}`);
      }
    }
  }
}

export function hashCapability(input: CapabilityRegistrationInput): string {
  const content = JSON.stringify([
    normalizeAddress(input.provider), input.name.trim().toLowerCase(), input.version,
    input.category, input.toolSchema, input.costPerCallUsd, input.avgLatencyMs,
    input.reputationScore,
  ]);
  return createHash('sha256').update(content).digest('hex');
}

export class AgentCapabilityRegistry {
  private capabilities: Map<string, AgentCapability> = new Map();

  constructor(private readonly verifyRegistration?: (input: CapabilityRegistrationInput) => boolean) {
    if (typeof verifyRegistration !== 'function') {
      throw new Error('Trusted provider and reputation verification is required');
    }
  }

  private snapshot(capability: AgentCapability): AgentCapability {
    return structuredClone(capability);
  }

  public registerCapability(input: CapabilityRegistrationInput): AgentCapability {
    // 校验、摘要和注册绑定同一深层快照，包含工具参数的嵌套结构。
    input = structuredClone(input);
    const provider = normalizeAddress(input.provider);
    if (typeof input.name !== 'string' || input.name.trim().length === 0) {
      throw new Error('Capability name cannot be empty');
    }
    if (typeof input.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(input.version)) {
      throw new Error(`Invalid semver version: ${input.version}`);
    }
    if (!isCapabilityCategory(input.category)) {
      throw new Error(`Invalid capability category: ${String(input.category)}`);
    }
    if (
      typeof input.costPerCallUsd !== 'number' ||
      input.costPerCallUsd <= 0 ||
      !Number.isFinite(input.costPerCallUsd)
    ) {
      throw new Error(`Cost per call must be a positive number: ${input.costPerCallUsd}`);
    }
    if (
      typeof input.avgLatencyMs !== 'number' ||
      input.avgLatencyMs < 0 ||
      !Number.isFinite(input.avgLatencyMs)
    ) {
      throw new Error(`Average latency must be non-negative: ${input.avgLatencyMs}`);
    }
    if (
      typeof input.reputationScore !== 'number' ||
      input.reputationScore < 0 ||
      input.reputationScore > 100 ||
      !Number.isFinite(input.reputationScore)
    ) {
      throw new Error(`Reputation score must be between 0 and 100: ${input.reputationScore}`);
    }
    validateToolSchema(input.toolSchema);
    // 同步验证器必须明确返回 true；Promise 等真值不能跳过注册校验。
    if (this.verifyRegistration?.(structuredClone(input)) !== true) {
      throw new Error('Provider and reputation verification failed');
    }

    const name = input.name.trim();
    const capabilityId = `cap_${provider.slice(2)}_${name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}_${input.version}`;
    if (this.capabilities.has(capabilityId)) {
      throw new Error(`Capability already registered: ${capabilityId}`);
    }

    const hash = hashCapability(input);
    const capability: AgentCapability = {
      capabilityId,
      provider,
      name,
      version: input.version,
      category: input.category,
      toolSchema: input.toolSchema,
      costPerCallUsd: input.costPerCallUsd,
      avgLatencyMs: input.avgLatencyMs,
      reputationScore: input.reputationScore,
      active: true,
      registeredAt: Date.now(),
      hash,
    };

    this.capabilities.set(capabilityId, this.snapshot(capability));
    return this.snapshot(capability);
  }

  public getCapability(capabilityId: string): AgentCapability | undefined {
    const capability = this.capabilities.get(capabilityId);
    return capability ? this.snapshot(capability) : undefined;
  }

  public listCapabilities(provider?: string): AgentCapability[] {
    const all = Array.from(this.capabilities.values());
    if (!provider) {
      return all.map((capability) => this.snapshot(capability));
    }
    const normalized = normalizeAddress(provider);
    return all.filter((c) => c.provider === normalized).map((capability) => this.snapshot(capability));
  }

  public updateCapabilityStatus(capabilityId: string, active: boolean): boolean {
    if (typeof active !== 'boolean') {
      throw new TypeError('Capability active status must be a boolean');
    }
    const existing = this.capabilities.get(capabilityId);
    if (!existing) {
      return false;
    }
    existing.active = active;
    return true;
  }

  public deregisterCapability(capabilityId: string): boolean {
    return this.capabilities.delete(capabilityId);
  }

  public queryCapabilities(query: CapabilityQuery): ParetoEvaluation[] {
    let filtered = Array.from(this.capabilities.values()).filter((c) => c.active);

    if (query.category) {
      filtered = filtered.filter((c) => c.category === query.category);
    }
    if (typeof query.maxCostUsd === 'number') {
      filtered = filtered.filter((c) => c.costPerCallUsd <= query.maxCostUsd!);
    }
    if (typeof query.maxLatencyMs === 'number') {
      filtered = filtered.filter((c) => c.avgLatencyMs <= query.maxLatencyMs!);
    }
    if (typeof query.minReputation === 'number') {
      filtered = filtered.filter((c) => c.reputationScore >= query.minReputation!);
    }
    if (query.keyword) {
      const kw = query.keyword.toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(kw) ||
          c.toolSchema.description.toLowerCase().includes(kw) ||
          c.toolSchema.parameters.some((p) => p.name.toLowerCase().includes(kw))
      );
    }

    const evaluations: ParetoEvaluation[] = filtered.map((c) => {
      const normalizedCostScore = 1 / (1 + c.costPerCallUsd * 100);
      const normalizedLatencyScore = 1 / (1 + c.avgLatencyMs / 1000);
      const repScore = c.reputationScore / 100;

      const score = repScore * 0.4 + normalizedCostScore * 0.35 + normalizedLatencyScore * 0.25;

      return {
        capability: this.snapshot(c),
        score,
        normalizedCostScore,
        normalizedLatencyScore,
        reputationScore: c.reputationScore,
      };
    });

    evaluations.sort((a, b) => b.score - a.score);

    if (typeof query.limit === 'number' && query.limit > 0) {
      return evaluations.slice(0, query.limit);
    }
    return evaluations;
  }

  public validateToolInvocationArgs(
    capabilityId: string,
    args: Record<string, unknown>
  ): ArgumentValidationResult {
    const capability = this.capabilities.get(capabilityId);
    if (!capability || !capability.active) {
      return {
        valid: false,
        errors: [`Capability not found: ${capabilityId}`],
      };
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      return {
        valid: false,
        errors: ['Tool arguments must be an object'],
      };
    }

    const errors: string[] = [];
    const schema = capability.toolSchema;

    for (const param of schema.parameters) {
      // Arguments must own the key; inherited Object.prototype values are not supplied arguments.
      const val = Object.hasOwn(args, param.name) ? args[param.name] : undefined;

      if (val === undefined) {
        if (param.required) {
          errors.push(`Missing required parameter: '${param.name}'`);
        }
        continue;
      }

      switch (param.type) {
        case 'string':
          if (typeof val !== 'string') {
            errors.push(`Parameter '${param.name}' must be a string, got ${typeof val}`);
          } else if (param.enum && !param.enum.includes(val)) {
            errors.push(
              `Parameter '${param.name}' value '${val}' is not in allowed enum: [${param.enum.join(', ')}]`
            );
          }
          break;
        case 'number':
          if (typeof val !== 'number' || !Number.isFinite(val)) {
            errors.push(`Parameter '${param.name}' must be a finite number, got ${typeof val}`);
          }
          break;
        case 'boolean':
          if (typeof val !== 'boolean') {
            errors.push(`Parameter '${param.name}' must be a boolean, got ${typeof val}`);
          }
          break;
        case 'array':
          if (!Array.isArray(val)) {
            errors.push(`Parameter '${param.name}' must be an array`);
          }
          break;
        case 'object':
          if (typeof val !== 'object' || val === null || Array.isArray(val)) {
            errors.push(`Parameter '${param.name}' must be an object`);
          }
          break;
      }
    }

    const knownParameters = new Set(schema.parameters.map((param) => param.name));
    // Generated tool schemas set additionalProperties: false, so unknown arguments must be rejected.
    for (const name of Object.keys(args)) {
      if (!knownParameters.has(name)) {
        errors.push(`Unknown parameter: '${name}'`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

export interface ArgumentValidationResult {
  valid: boolean;
  errors: string[];
}
