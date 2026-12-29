import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSubgraphIndexer, type IndexedPaymentEvent } from '../src/lib/agent-subgraph-indexer.ts';

const A = '0x1111111111111111111111111111111111111111' as const;
const B = '0x2222222222222222222222222222222222222222' as const;

function event(overrides: Partial<IndexedPaymentEvent> = {}): IndexedPaymentEvent {
  return {
    eventId: 'evt-1',
    txHash: '0xtx',
    blockNumber: 10,
    payerAddress: A,
    recipientAddress: B,
    network: 'kite-mainnet',
    amountAtomic: 100n,
    status: 'SETTLED',
    timestamp: 1000,
    ...overrides,
  };
}

test('rejects malformed payment events before indexing or changing metrics', () => {
  const indexer = new AgentSubgraphIndexer();
  indexer.ingest(event());

  assert.throws(() => indexer.ingest(event({ eventId: ' ', amountAtomic: -1n })), /eventId/);
  assert.throws(() => indexer.ingest(event({ eventId: 'evt-2', amountAtomic: -1n })), /amount/);
  assert.throws(() => indexer.ingest(event({ eventId: 'evt-3', status: 'BOGUS' as IndexedPaymentEvent['status'] })), /status/);
  assert.throws(() => indexer.ingest(event({ eventId: 'evt-4', blockNumber: Number.NaN })), /blockNumber/);
  assert.throws(() => indexer.ingest(event({ eventId: 'evt-5', timestamp: 1.5 })), /timestamp/);

  assert.equal(indexer.size(), 1);
  assert.equal(indexer.getMetrics().totalSettledVolumeAtomic, 100n);
});

test('rejects invalid pagination parameters instead of wrapping slice bounds', () => {
  const indexer = new AgentSubgraphIndexer();
  indexer.ingest(event());

  assert.throws(() => indexer.query({}, -1), /limit/);
  assert.throws(() => indexer.query({}, 10, -1), /offset/);
  assert.throws(() => indexer.query({}, Number.NaN), /limit/);
  assert.deepEqual(indexer.query({}, 0, 0), []);
});
