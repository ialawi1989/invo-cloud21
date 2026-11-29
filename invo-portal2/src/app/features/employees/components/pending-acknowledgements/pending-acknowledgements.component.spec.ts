import { describe, expect, it } from 'vitest';
import type { AssetAssignment } from '../../services/employee-asset.service';
import { pendingSignatures } from './pending-acknowledgements.component';

const row = (id: string, ackStatus: AssetAssignment['ackStatus']) => ({ id, ackStatus } as AssetAssignment);

describe('pendingSignatures', () => {
  it('keeps only the assignments whose acknowledgement is Pending', () => {
    const out = pendingSignatures([row('a', 'Pending'), row('b', 'Signed'), row('c', 'none'), row('d', 'Pending')]);
    expect(out.map(r => r.id)).toEqual(['a', 'd']);
  });

  it('is empty when nothing is waiting', () => {
    expect(pendingSignatures([row('a', 'Signed'), row('b', 'none')])).toEqual([]);
    expect(pendingSignatures([])).toEqual([]);
  });
});
