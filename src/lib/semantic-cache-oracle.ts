import crypto from 'node:crypto';

export interface CacheEntry {
  cacheKey: string;
  generationId: string;
  promptHash: string;
  topic: string;
  responsePayload: string;
  responseDigest: string;
  provider: string;
  cachedAt: number;
  expiresAt: number;
  basePriceUsd: number;
  discountBps: number; // e.g. 8000 = 80% discount
  hitCount: number;
  totalSavingsUsd: number;
}

export interface CacheLookupResult {
  hit: boolean;
  entry?: CacheEntry;
  effectivePriceUsd?: number;
  savingsUsd?: number;
  proof?: CacheHitProof;
  reason?: 'NOT_FOUND' | 'EXPIRED' | 'REVOKED';
}

export interface CacheHitProof {
  cacheKey: string;
  generationId: string;
  promptHash: string;
  responseDigest: string;
  provider: string;
  effectivePriceUsd: number;
  discountBps: number;
  validUntil: number;
  proofSignature: string;
}

export interface CacheOracleMetrics {
  totalLookups: number;
  totalHits: number;
  totalMisses: number;
  hitRatio: number;
  activeEntries: number;
  totalUsdSaved: number;
}

export interface CacheRegisterParams {
  prompt: string;
  topic?: string;
  responsePayload: string;
  provider: string;
  basePriceUsd: number;
  discountBps?: number; // default 8000 (80%)
  ttlSeconds?: number;  // default 3600 (1 hour)
}

// Keep accumulated savings finite when huge valid base prices overflow the sum.
function addSavings(current: number, delta: number): number {
  const total = current + delta;
  return Number.isFinite(total) ? total : Number.MAX_VALUE;
}

function proofPayload(proof: CacheHitProof): string {
  return JSON.stringify([
    proof.cacheKey, proof.generationId, proof.promptHash, proof.responseDigest,
    proof.provider, proof.effectivePriceUsd, proof.discountBps, proof.validUntil,
  ]);
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function normalizeProvider(provider: unknown): string {
  if (typeof provider !== 'string' || provider.trim().length === 0) {
    throw new Error('Provider cannot be empty');
  }
  return provider.trim().toLowerCase();
}

/** Keeps discounted prices finite for large valid base prices; divide before multiplying. */
function discountedPrice(basePriceUsd: number, discountBps: number): number {
  const raw = basePriceUsd * ((10000 - discountBps) / 10000);
  const rounded = Number(raw.toPrecision(15));
  // toPrecision can round values near Number.MAX_VALUE up to Infinity.
  return Number.isFinite(rounded) ? rounded : raw;
}

export class SemanticCacheOracle {
  constructor(private readonly signingKey?: string) {}

  private entries = new Map<string, CacheEntry>();
  private totalLookups = 0;
  private totalHits = 0;
  private totalMisses = 0;
  private totalUsdSaved = 0;

  /**
   * Normalizes prompt text and computes a deterministic SHA-256 hash.
   */
  public static hashPrompt(prompt: string): string {
    if (typeof prompt !== 'string' || prompt.trim().length === 0) {
      throw new Error('Prompt cannot be empty');
    }
    const normalized = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
    return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  }

  /**
   * Computes a deterministic SHA-256 digest of response payload.
   */
  public static digestPayload(payload: string): string {
    if (typeof payload !== 'string') {
      throw new Error('Response payload must be a string');
    }
    return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
  }

  /**
   * Registers a prompt response into the semantic cache.
   */
  public register(params: CacheRegisterParams): CacheEntry {
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      throw new Error('Cache registration parameters must be an object');
    }
    if (typeof params.prompt !== 'string' || params.prompt.trim().length === 0) {
      throw new Error('Prompt cannot be empty');
    }
    if (params.topic !== undefined && typeof params.topic !== 'string') {
      throw new Error('Topic must be a string');
    }
    const provider = normalizeProvider(params.provider);
    if (!Number.isFinite(params.basePriceUsd) || params.basePriceUsd <= 0) {
      throw new Error('Base price must be greater than zero');
    }

    const discountBps = params.discountBps ?? 8000;
    if (!Number.isInteger(discountBps) || discountBps < 0 || discountBps > 9500) {
      throw new Error(`Discount BPS must be between 0 and 9500 (received ${discountBps})`);
    }

    const effectivePrice = discountedPrice(params.basePriceUsd, discountBps);
    if (!Number.isFinite(effectivePrice) || effectivePrice <= 0) {
      throw new Error('Discounted price must be a positive finite number');
    }

    const ttl = params.ttlSeconds ?? 3600;
    if (!Number.isSafeInteger(ttl) || ttl <= 0) {
      throw new Error('TTL must be greater than zero');
    }

    const promptHash = SemanticCacheOracle.hashPrompt(params.prompt);
    const responseDigest = SemanticCacheOracle.digestPayload(params.responsePayload);
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = now + ttl;
    if (!isTimestamp(now) || !isTimestamp(expiresAt)) throw new Error('Invalid cache expiry timestamp');
    const cacheKey = crypto
      .createHash('sha256')
      .update(`${provider}:${promptHash}`)
      .digest('hex');

    const entry: CacheEntry = {
      cacheKey,
      generationId: crypto.randomUUID(),
      promptHash,
      topic: params.topic && params.topic.trim().length > 0 ? params.topic.trim() : 'general',
      responsePayload: params.responsePayload,
      responseDigest,
      provider,
      cachedAt: now,
      expiresAt,
      basePriceUsd: params.basePriceUsd,
      discountBps,
      hitCount: 0,
      totalSavingsUsd: 0,
    };

    this.entries.set(cacheKey, entry);
    return { ...entry };
  }

  /**
   * Queries the cache for a given prompt and provider.
   */
  public lookup(
    prompt: string,
    provider: string,
    now: number = Math.floor(Date.now() / 1000)
  ): CacheLookupResult {
    // 无效时钟会绕过到期比较，必须在命中统计和缓存状态变化之前拒绝。
    if (!isTimestamp(now)) throw new Error('Invalid cache lookup clock');
    const promptHash = SemanticCacheOracle.hashPrompt(prompt);
    const normalizedProvider = normalizeProvider(provider);
    this.totalLookups++;
    const cacheKey = crypto
      .createHash('sha256')
      .update(`${normalizedProvider}:${promptHash}`)
      .digest('hex');

    const entry = this.entries.get(cacheKey);
    if (!entry) {
      this.totalMisses++;
      return { hit: false, reason: 'NOT_FOUND' };
    }

    if (now >= entry.expiresAt) {
      this.entries.delete(cacheKey);
      this.totalMisses++;
      return { hit: false, reason: 'EXPIRED' };
    }

    // Cache Hit!
    this.totalHits++;
    entry.hitCount++;

    const effectivePriceUsd = discountedPrice(entry.basePriceUsd, entry.discountBps);
    const savingsUsd = Number((entry.basePriceUsd - effectivePriceUsd).toPrecision(15));

    entry.totalSavingsUsd = addSavings(entry.totalSavingsUsd, savingsUsd);
    this.totalUsdSaved = addSavings(this.totalUsdSaved, savingsUsd);

    const proof = this.generateProof(entry, effectivePriceUsd);

    return {
      hit: true,
      entry: { ...entry },
      effectivePriceUsd,
      savingsUsd,
      proof,
    };
  }

  /**
   * Generates a signed cryptographic proof of cache hit.
   */
  private generateProof(entry: CacheEntry, effectivePriceUsd: number): CacheHitProof {
    const proof: CacheHitProof = {
      cacheKey: entry.cacheKey,
      generationId: entry.generationId,
      promptHash: entry.promptHash,
      responseDigest: entry.responseDigest,
      provider: entry.provider,
      effectivePriceUsd,
      discountBps: entry.discountBps,
      validUntil: entry.expiresAt,
      proofSignature: '',
    };
    // Without a trusted secret, the cache can still be queried locally, but its
    // output cannot be presented as an authenticated discount entitlement.
    if (this.signingKey) {
      proof.proofSignature = crypto.createHmac('sha256', this.signingKey).update(proofPayload(proof)).digest('hex');
    }
    return proof;
  }

  /**
   * Validates a cache hit proof.
   */
  public static verifyProof(
    proof: CacheHitProof,
    now: number = Math.floor(Date.now() / 1000),
    trustedSigningKey?: string,
    isActive?: (proof: CacheHitProof) => boolean
  ): boolean {
    if (!isTimestamp(now) || !proof || !trustedSigningKey || !isActive) {
      return false;
    }
    // 标量字段只读一次；到期检查、活动查询和MAC必须认证同一份证明内容。
    const snapshot: CacheHitProof = {
      cacheKey: proof.cacheKey,
      generationId: proof.generationId,
      promptHash: proof.promptHash,
      responseDigest: proof.responseDigest,
      provider: proof.provider,
      effectivePriceUsd: proof.effectivePriceUsd,
      discountBps: proof.discountBps,
      validUntil: proof.validUntil,
      proofSignature: proof.proofSignature,
    };
    if (!isTimestamp(snapshot.validUntil) || now >= snapshot.validUntil || !/^[0-9a-f]{64}$/i.test(snapshot.proofSignature)) {
      return false;
    }
    try {
      // 同步活动策略只接受true；给回调独立副本，避免其改写MAC输入或调用方对象。
      if (isActive({ ...snapshot }) !== true) return false;
    } catch {
      return false;
    }
    const expectedSig = crypto.createHmac('sha256', trustedSigningKey).update(proofPayload(snapshot)).digest();
    return crypto.timingSafeEqual(Buffer.from(snapshot.proofSignature, 'hex'), expectedSig);
  }

  /** Verify both authentication and current cache membership after revocation. */
  public verifyIssuedProof(proof: CacheHitProof, now: number = Math.floor(Date.now() / 1000)): boolean {
    return SemanticCacheOracle.verifyProof(proof, now, this.signingKey, (candidate) =>
      this.entries.get(candidate.cacheKey)?.generationId === candidate.generationId
    );
  }

  /**
   * Invalidates a specific cache entry.
   */
  public invalidate(cacheKey: string): boolean {
    if (typeof cacheKey !== 'string' || cacheKey.trim().length === 0) {
      return false;
    }
    return this.entries.delete(cacheKey.trim().toLowerCase());
  }

  /**
   * Invalidates all cache entries for a specific provider.
   */
  public invalidateByProvider(provider: string): number {
    const p = normalizeProvider(provider);
    let count = 0;
    for (const [key, entry] of this.entries.entries()) {
      if (entry.provider === p) {
        this.entries.delete(key);
        count++;
      }
    }
    return count;
  }

  /**
   * Returns current cache telemetry metrics.
   */
  public getMetrics(now: number = Math.floor(Date.now() / 1000)): CacheOracleMetrics {
    if (!isTimestamp(now)) throw new Error('Invalid cache metrics clock');
    const hitRatio = this.totalLookups > 0 ? Number((this.totalHits / this.totalLookups).toFixed(4)) : 0;
    // Entries expire by time, not by access; report only live entries even before a lookup prunes them.
    let activeEntries = 0;
    for (const entry of this.entries.values()) {
      if (now < entry.expiresAt) activeEntries++;
    }
    return {
      totalLookups: this.totalLookups,
      totalHits: this.totalHits,
      totalMisses: this.totalMisses,
      hitRatio,
      activeEntries,
      totalUsdSaved: this.totalUsdSaved,
    };
  }
}
