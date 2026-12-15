import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
import { AgentInvoiceGenerator } from '../src/lib/agent-invoice-generator.js';
const create = (engine: AgentInvoiceGenerator) =>
  engine.createInvoice({
    issuerAgent: B,
    payerAgent: A,
    recipientAddress: B,
    network: 'eip155:2368',
    items: [
      { id: 'item', description: 'tool', quantity: 1, unitPriceAtomic: 10n },
    ],
  });
const tx = `0x${'ab'.repeat(32)}`;
test('a verifier cannot reenter settlement and reuse one payment on two invoices', () => {
  const engine = new AgentInvoiceGenerator();
  const first = create(engine);
  const second = create(engine);
  let denied = false;
  engine.markSettled(first.invoiceId, tx, () => {
    try {
      engine.markSettled(second.invoiceId, tx, () => true);
    } catch {
      denied = true;
    }
    return true;
  });
  assert.equal(denied, true);
  assert.equal(engine.getInvoice(first.invoiceId)?.status, 'SETTLED');
  assert.equal(engine.getInvoice(second.invoiceId)?.status, 'ISSUED');
});
test('the same invoice cannot be settled reentrantly with another payment', () => {
  const engine = new AgentInvoiceGenerator();
  const invoice = create(engine);
  let denied = false;
  engine.markSettled(invoice.invoiceId, tx, () => {
    try {
      engine.markSettled(invoice.invoiceId, `0x${'cd'.repeat(32)}`, () => true);
    } catch {
      denied = true;
    }
    return true;
  });
  assert.equal(denied, true);
  assert.equal(engine.getInvoice(invoice.invoiceId)?.settlementTxHash, tx);
});
test('verification failure releases temporary reservations for a legitimate retry', () => {
  const engine = new AgentInvoiceGenerator();
  const invoice = create(engine);
  assert.throws(() => engine.markSettled(invoice.invoiceId, tx, () => false));
  assert.equal(engine.getInvoice(invoice.invoiceId)?.status, 'ISSUED');
  assert.equal(
    engine.markSettled(invoice.invoiceId, tx, () => true).status,
    'SETTLED'
  );
});
