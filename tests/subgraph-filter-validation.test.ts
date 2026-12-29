import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSubgraphIndexer, type IndexedPaymentEvent, type SubgraphQueryFilter } from '../src/lib/agent-subgraph-indexer.ts';

const A = '0x1111111111111111111111111111111111111111' as const;
const B = '0x2222222222222222222222222222222222222222' as const;

function event(overrides: Partial<IndexedPaymentEvent> = {}): IndexedPaymentEvent {
  return {
    eventId: 'evt-1',
    txHash: '0xabc',
    blockNumber: 10,
    payerAddress: A,
    recipientAddress: B,
    network: 'eip155:2368',
    amountAtomic: 100n,
    status: 'SETTLED',
    timestamp: 1000,
    ...overrides,
  };
}

function indexerWithEvents(): AgentSubgraphIndexer {
  const indexer = new AgentSubgraphIndexer();
  indexer.ingest(event());
  indexer.ingest(event({ eventId: 'evt-2', blockNumber: 20, timestamp: 2000, status: 'FAILED', amountAtomic: 50n }));
  return indexer;
}

test('query rejects invalid filter values instead of silently matching or crashing', () => {
  const indexer = indexerWithEvents();
  const invalidFilters: SubgraphQueryFilter[] = [
    { fromBlock: Number.NaN },
    { toBlock: Number.POSITIVE_INFINITY },
    { fromBlock: -1 },
    { toBlock: 1.5 },
    { fromTimestamp: Number.NaN },
    { toTimestamp: -1 },
    { payerAddress: '   ' },
    { recipientAddress: 123 as unknown as string },
    { network: 42 as unknown as string },
    { status: 'BOGUS' as SubgraphQueryFilter['status'] },
  ];
  for (const filter of invalidFilters) {
    assert.throws(() => indexer.query(filter), /filter|payerAddress|recipientAddress|network|status|fromBlock|toBlock|fromTimestamp|toTimestamp/);
    assert.throws(() => indexer.getMetrics(filter), /filter|payerAddress|recipientAddress|network|status|fromBlock|toBlock|fromTimestamp|toTimestamp/);
  }
  assert.throws(() => indexer.query(null as unknown as SubgraphQueryFilter), /filter/);
});

test('valid range and identity filters keep their existing matching behavior', () => {
  const indexer = indexerWithEvents();
  assert.deepEqual(indexer.query({ fromBlock: 10, toBlock: 20 }).map(e => e.eventId), ['evt-2', 'evt-1']);
  assert.deepEqual(indexer.query({ fromTimestamp: 1500, toTimestamp: 2500 }).map(e => e.eventId), ['evt-2']);
  assert.deepEqual(indexer.query({ payerAddress: A.toUpperCase().replace('0X', '0x') }).map(e => e.eventId), ['evt-2', 'evt-1']);
  assert.deepEqual(indexer.query({ status: 'FAILED' }).map(e => e.eventId), ['evt-2']);
  assert.equal(indexer.getMetrics({ network: 'eip155:2368' }).totalEventsCount, 2);
});
