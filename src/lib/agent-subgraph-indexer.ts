/**
 * Autonomous AI Agent Event Subgraph & Micro-Indexer for x402 on-chain activities.
 * Indexes payment requests, settlements, and agent-to-agent interactions
 * with multi-index query filtering and aggregated volume analytics.
 */

export interface IndexedPaymentEvent {
  eventId: string;
  txHash: string;
  blockNumber: number;
  payerAddress: string;
  recipientAddress: string;
  network: string;
  amountAtomic: bigint;
  status: 'SETTLED' | 'FAILED' | 'PENDING';
  timestamp: number;
}

export interface SubgraphQueryFilter {
  payerAddress?: string;
  recipientAddress?: string;
  network?: string;
  status?: 'SETTLED' | 'FAILED' | 'PENDING';
  fromBlock?: number;
  toBlock?: number;
  fromTimestamp?: number;
  toTimestamp?: number;
}

export interface SubgraphVolumeMetrics {
  totalSettledVolumeAtomic: bigint;
  totalEventsCount: number;
  settledCount: number;
  failedCount: number;
  uniquePayersCount: number;
  uniqueRecipientsCount: number;
}

const PAYMENT_STATUSES: ReadonlySet<string> = new Set(['SETTLED', 'FAILED', 'PENDING']);

function assertValidEvent(event: IndexedPaymentEvent): void {
  if (typeof event.eventId !== 'string' || event.eventId.trim().length === 0) {
    throw new Error('Payment event requires a non-empty eventId');
  }
  if (typeof event.txHash !== 'string' || event.txHash.trim().length === 0) {
    throw new Error('Payment event requires a non-empty txHash');
  }
  if (!Number.isSafeInteger(event.blockNumber) || event.blockNumber < 0) {
    throw new Error('Payment event blockNumber must be a non-negative safe integer');
  }
  if (typeof event.payerAddress !== 'string' || event.payerAddress.trim().length === 0 ||
      typeof event.recipientAddress !== 'string' || event.recipientAddress.trim().length === 0) {
    throw new Error('Payment event requires payer and recipient addresses');
  }
  if (typeof event.network !== 'string' || event.network.trim().length === 0) {
    throw new Error('Payment event requires a network');
  }
  if (typeof event.amountAtomic !== 'bigint' || event.amountAtomic < 0n) {
    throw new Error('Payment event amount must be a non-negative bigint');
  }
  if (!PAYMENT_STATUSES.has(event.status)) {
    throw new Error(`Unsupported payment event status: ${String(event.status)}`);
  }
  if (!Number.isSafeInteger(event.timestamp) || event.timestamp < 0) {
    throw new Error('Payment event timestamp must be a non-negative safe integer');
  }
}

export class AgentSubgraphIndexer {
  private events: Map<string, IndexedPaymentEvent> = new Map();
  private payerIndex: Map<string, Set<string>> = new Map();
  private recipientIndex: Map<string, Set<string>> = new Map();

  /**
   * Ingests a new payment event into the indexer.
   */
  public ingest(event: IndexedPaymentEvent): void {
    assertValidEvent(event);
    const payerKey = event.payerAddress.toLowerCase();
    const recipientKey = event.recipientAddress.toLowerCase();
    const previous = this.events.get(event.eventId);
    if (previous) {
      this.payerIndex.get(previous.payerAddress)?.delete(event.eventId);
      this.recipientIndex.get(previous.recipientAddress)?.delete(event.eventId);
    }

    this.events.set(event.eventId, {
      ...event,
      payerAddress: payerKey,
      recipientAddress: recipientKey,
    });

    if (!this.payerIndex.has(payerKey)) {
      this.payerIndex.set(payerKey, new Set());
    }
    this.payerIndex.get(payerKey)!.add(event.eventId);

    if (!this.recipientIndex.has(recipientKey)) {
      this.recipientIndex.set(recipientKey, new Set());
    }
    this.recipientIndex.get(recipientKey)!.add(event.eventId);
  }

  /**
   * Queries events matching the criteria.
   */
  public query(filter: SubgraphQueryFilter = {}, limit: number = 100, offset: number = 0): IndexedPaymentEvent[] {
    if (!Number.isSafeInteger(limit) || limit < 0) {
      throw new RangeError('Query limit must be a non-negative safe integer');
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new RangeError('Query offset must be a non-negative safe integer');
    }
    let candidateEventIds: Set<string> | null = null;
    assertValidQueryFilter(filter);

    if (filter.payerAddress) {
      candidateEventIds = this.payerIndex.get(filter.payerAddress.toLowerCase()) ?? new Set();
    }

    if (filter.recipientAddress) {
      const recipientIds = this.recipientIndex.get(filter.recipientAddress.toLowerCase()) ?? new Set();
      if (candidateEventIds === null) {
        candidateEventIds = recipientIds;
      } else {
        candidateEventIds = new Set([...candidateEventIds].filter((id) => recipientIds.has(id)));
      }
    }

    const baseList: IndexedPaymentEvent[] = candidateEventIds
      ? Array.from(candidateEventIds).map((id) => this.events.get(id)!).filter(Boolean)
      : Array.from(this.events.values());

    const filtered = baseList.filter((event) => {
      if (filter.network && event.network !== filter.network) return false;
      if (filter.status && event.status !== filter.status) return false;
      if (filter.fromBlock !== undefined && event.blockNumber < filter.fromBlock) return false;
      if (filter.toBlock !== undefined && event.blockNumber > filter.toBlock) return false;
      if (filter.fromTimestamp !== undefined && event.timestamp < filter.fromTimestamp) return false;
      if (filter.toTimestamp !== undefined && event.timestamp > filter.toTimestamp) return false;
      return true;
    });

    // Sort descending by timestamp
    filtered.sort((a, b) => b.timestamp - a.timestamp);

    // 查询是独立快照，外部修改不能绕过 payer/recipient 索引更新或改写统计依据。
    return filtered.slice(offset, offset + limit).map((event) => ({ ...event }));
  }

  /**
   * Aggregates total volume and failure statistics.
   */
  public getMetrics(filter: SubgraphQueryFilter = {}): SubgraphVolumeMetrics {
    const events = this.query(filter, Number.MAX_SAFE_INTEGER, 0);

    let totalSettledVolumeAtomic = 0n;
    let settledCount = 0;
    let failedCount = 0;
    const uniquePayers = new Set<string>();
    const uniqueRecipients = new Set<string>();

    for (const ev of events) {
      uniquePayers.add(ev.payerAddress);
      uniqueRecipients.add(ev.recipientAddress);

      if (ev.status === 'SETTLED') {
        settledCount++;
        totalSettledVolumeAtomic += ev.amountAtomic;
      } else if (ev.status === 'FAILED') {
        failedCount++;
      }
    }

    return {
      totalSettledVolumeAtomic,
      totalEventsCount: events.length,
      settledCount,
      failedCount,
      uniquePayersCount: uniquePayers.size,
      uniqueRecipientsCount: uniqueRecipients.size,
    };
  }

  public size(): number {
    return this.events.size;
  }
}

function assertValidQueryFilter(filter: SubgraphQueryFilter): void {
  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
    throw new Error('Query filter must be an object');
  }
  for (const field of ['payerAddress', 'recipientAddress', 'network'] as const) {
    const value = filter[field];
    if (value !== undefined && (typeof value !== 'string' || value.trim().length === 0)) {
      throw new Error(`Query ${field} must be a non-empty string`);
    }
  }
  if (filter.status !== undefined &&
      filter.status !== 'SETTLED' && filter.status !== 'FAILED' && filter.status !== 'PENDING') {
    throw new Error(`Unsupported payment status filter: ${String(filter.status)}`);
  }
  for (const field of ['fromBlock', 'toBlock', 'fromTimestamp', 'toTimestamp'] as const) {
    const value = filter[field];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new Error(`Query ${field} must be a non-negative safe integer`);
    }
  }
}
