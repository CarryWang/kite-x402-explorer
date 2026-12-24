import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentInvoiceGenerator } from '../src/lib/agent-invoice-generator.js';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const createInvoice = (engine: AgentInvoiceGenerator) =>
  engine.createInvoice({
    issuerAgent: B,
    payerAgent: A,
    recipientAddress: B,
    network: 'eip155:2368',
    items: [{ id: 'item', description: 'tool', quantity: 1, unitPriceAtomic: 10n }],
  });

test('settlement rejects missing or blank transaction hashes before verification', () => {
  const engine = new AgentInvoiceGenerator();
  const invoice = createInvoice(engine);
  let verified = false;

  for (const txHash of [undefined, null, '', '   ']) {
    assert.throws(
      () => engine.markSettled(invoice.invoiceId, txHash as unknown as string, () => {
        verified = true;
        return true;
      }),
      /already used or missing/
    );
  }

  assert.equal(verified, false);
  assert.equal(engine.getInvoice(invoice.invoiceId)?.status, 'ISSUED');
  const tx = `0x${'ab'.repeat(32)}`;
  assert.equal(engine.markSettled(invoice.invoiceId, tx, () => true).status, 'SETTLED');
});
