// Store/application boundary: integer kopecks, never floating point arithmetic.
export function minorToRub(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new RangeError('Invalid RUB minor amount');
  const n = BigInt(minor);
  return `${n / 100n}.${String(n % 100n).padStart(2, '0')}`;
}
export function rubToMinor(decimal: string): number {
  if (typeof decimal !== 'string' || !/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$(?![\\s\\S])/.test(decimal) || decimal.length > 19) {
    throw new RangeError('Invalid RUB decimal amount');
  }
  const [whole, fraction = ''] = decimal.split('.');
  const n = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('RUB amount overflow');
  return Number(n);
}
export function merchandiseTotalMinor(unit: number, quantity: number, discount: number): number {
  minorToRub(unit);
  minorToRub(discount);
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError('Invalid quantity');
  const total = BigInt(unit) * BigInt(quantity) - BigInt(discount);
  if (total < 0n || total > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Invalid total');
  return Number(total);
}
