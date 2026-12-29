import { KITE_CHAINS } from '../types/kite.js';
import type { PaymentProofRecord, ProofSource } from '../types/proof.js';
import { validateReceiptEvidence } from './receipt-exporter.js';
import { formatTokenUnits } from './token-amount.js';

function bucket() {
  return { attempts: 0, successes: 0, totals: new Map<string, bigint>() };
}

export function paymentStats(records: readonly PaymentProofRecord[]) {
  const groups = { reported: bucket(), simulation: bucket() };
  let excluded = 0;
  for (const record of records) {
    let source: ProofSource;
    try {
      source = validateReceiptEvidence(record);
    } catch {
      // Legacy storage can contain inconsistent status and source combinations.
      excluded++;
      continue;
    }
    const group = groups[source];
    group.attempts++;
    if (record.status !== 'settled' && record.status !== 'simulated') continue;
    group.successes++;
    const chain = KITE_CHAINS[record.network];
    const key = chain.network + '/' + record.tokenAddress.toLowerCase();
    group.totals.set(key, (group.totals.get(key) ?? 0n) + BigInt(record.amountRaw));
  }
  return { ...groups, excluded };
}

export function formatPaymentTotal(key: string, raw: bigint) {
  const [network, address] = key.split('/');
  const chain = KITE_CHAINS[network];
  const amount = address === chain.assetAddress.toLowerCase()
    ? formatTokenUnits(raw.toString(), chain.assetDecimals, chain.assetSymbol)
    : `${raw} base units · ${address}`;
  return `${amount} · ${chain.name}`;
}
