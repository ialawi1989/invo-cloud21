import Decimal from 'decimal.js';

/**
 * Money for matching is integer MINOR units (1.250 with 3 decimals is 1250). Sums of integers are exact, so `0.100 + 0.200`
 * equals `0.300` here, which `0.1 + 0.2` in floats does not.
 */

const scale = (afterDecimal: number) => new Decimal(10).pow(Math.max(0, Math.floor(afterDecimal) || 0));

/** The size of an amount in minor units, rounded half up. The sign is dropped: the side is carried separately. */
export function toMinor(value: number | string, afterDecimal: number): number {
  let d: Decimal;
  try { d = new Decimal(typeof value === 'number' ? String(value) : value.trim() || '0'); } catch { return 0; }
  if (!d.isFinite()) return 0;
  return d.abs().times(scale(afterDecimal)).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

/** Minor units back to a number of major units (for display through the money pipe). */
export function fromMinor(minor: number, afterDecimal: number): number {
  return new Decimal(minor).div(scale(afterDecimal)).toNumber();
}

/** Exact sum of minor-unit integers. */
export function sumMinor(values: readonly number[]): number {
  return values.reduce((s, v) => s.plus(v), new Decimal(0)).toNumber();
}
