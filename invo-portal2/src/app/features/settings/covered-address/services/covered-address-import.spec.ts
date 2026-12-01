import { describe, expect, it } from 'vitest';
import { mergeCoveredAddresses } from './covered-address-import';
import { CoveredAddressRow } from './covered-address.types';

const row = (address: string, deliveryCharge = 0) => ({ address, deliveryCharge } as unknown as CoveredAddressRow);

describe('mergeCoveredAddresses', () => {
  const existing = [row('Manama', 1), row('Riffa', 2)];
  const incoming = [row('manama', 5), row('Isa Town', 3)];

  it('add_update: updates a matching address (any case), creates the rest', () => {
    const { merged, counts } = mergeCoveredAddresses(existing, incoming, 'add_update');
    expect(counts).toMatchObject({ total: 2, created: 1, updated: 1, skipped: 0, successful: 2 });
    expect(merged.map(r => r.address)).toEqual(['manama', 'Riffa', 'Isa Town']);
    expect(merged[0].deliveryCharge).toBe(5);
  });

  it('add_only: leaves existing addresses untouched and counts them as skipped', () => {
    const { merged, counts } = mergeCoveredAddresses(existing, incoming, 'add_only');
    expect(counts).toMatchObject({ created: 1, updated: 0, skipped: 1 });
    expect(merged.find(r => r.address === 'Manama')!.deliveryCharge).toBe(1);
    expect(merged).toHaveLength(3);
  });

  it('override: the file replaces everything', () => {
    const { merged, counts } = mergeCoveredAddresses(existing, incoming, 'override');
    expect(counts).toMatchObject({ created: 2, updated: 0, skipped: 0 });
    expect(merged).toEqual(incoming);
  });

  it('does not touch the inputs', () => {
    mergeCoveredAddresses(existing, incoming, 'add_update');
    expect(existing.map(r => r.address)).toEqual(['Manama', 'Riffa']);
  });
});
