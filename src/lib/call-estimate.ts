import { usdToAtomicUnits } from './price-units.js';

export function estimateCalls(price: string, decimals: number, calls: string) {
  if (!/^(?:[1-9][0-9]{0,7}|100000000)$/.test(calls)) {
    return { error: 'Enter a whole number from 1 to 100,000,000 without separators.' };
  }
  const units = usdToAtomicUnits(price, decimals);
  if (units === null) return { error: 'Price unavailable for this network.' };

  const total = BigInt(units) * BigInt(calls);
  const scale = 10n ** BigInt(decimals);
  const fraction = (total % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return { usd: (total / scale).toString() + (fraction ? '.' + fraction : '') };
}
