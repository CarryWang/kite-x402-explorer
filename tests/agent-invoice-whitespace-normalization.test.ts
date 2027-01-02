import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentInvoiceGenerator } from '../src/lib/agent-invoice-generator.js';

const base = {
  issuerAgent: 'issuer',
  payerAgent: 'payer',
  recipientAddress: 'recipient',
  network: 'kite-mainnet',
  items: [{ id: 'item', description: 'service', quantity: 1, unitPriceAtomic: 10n }],
};

test('invoice identifiers are trimmed before storage, listing and checksum validation', () => {
  const generator = new AgentInvoiceGenerator();
  const invoice = generator.createInvoice({
    ...base,
    issuerAgent: '  Issuer  ',
    payerAgent: ' Payer ',
    recipientAddress: ' Recipient ',
    network: ' kite-mainnet ',
    currencySymbol: ' USDC ',
  });

  assert.equal(invoice.issuerAgent, 'issuer');
  assert.equal(invoice.payerAgent, 'payer');
  assert.equal(invoice.recipientAddress, 'recipient');
  assert.equal(invoice.network, 'kite-mainnet');
  assert.equal(invoice.currencySymbol, 'USDC');
  assert.deepEqual(generator.listByAgent('issuer').map((item) => item.invoiceId), [invoice.invoiceId]);
  assert.deepEqual(generator.listByAgent('  ISSUER  ').map((item) => item.invoiceId), [invoice.invoiceId]);
});

test('networks differing only by surrounding whitespace share settlement replay protection', () => {
  const generator = new AgentInvoiceGenerator();
  const first = generator.createInvoice(base);
  const second = generator.createInvoice({ ...base, network: '  KITE-MAINNET  ' });

  generator.markSettled(first.invoiceId, '0xabc', () => true);
  assert.throws(
    () => generator.markSettled(second.invoiceId, '0xabc', () => true),
    /already used/i,
  );
  assert.equal(generator.getInvoice(second.invoiceId)?.status, 'ISSUED');
});

test('listByAgent rejects blank or non-string agent identifiers', () => {
  const generator = new AgentInvoiceGenerator();
  for (const agent of ['', '   ', undefined as unknown as string]) {
    assert.throws(() => generator.listByAgent(agent), /Agent address/);
  }
});
