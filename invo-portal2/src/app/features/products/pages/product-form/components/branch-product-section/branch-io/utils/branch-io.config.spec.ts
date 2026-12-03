import { describe, expect, it } from 'vitest';
import { BranchImportCtx, buildBranchImportConfig } from './branch-io.config';

const t = (k: string) => k;

function cfg(apply: BranchImportCtx['apply']) {
  return buildBranchImportConfig({
    kind: 'serials', defaultBranchName: 'Main',
    resolveBranch: () => 0, existsInBranch: () => false, apply,
  }, t);
}

describe('branch import result', () => {
  it('lists every skipped row with its reason, on the file line numbers', async () => {
    const config = cfg(() => ({
      added: 1, updated: 0, skipped: 2,
      skippedRows: [{ index: 1, name: 'SN-2', reason: 'exists' }, { index: 2, name: '', reason: 'no key' }],
    }));
    const res: any = await config.submit(
      [{ serial: 'SN-1' }, { serial: 'SN-2' }, { serial: '' }],
      { lines: [1, 4, 6], mode: 'add', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' });
    expect(res.result).toMatchObject({ created: 1, updated: 0, skipped: 2, total: 3 });
    expect(res.result.errors).toEqual([
      { row: 4, name: 'SN-2', error: 'exists' },
      { row: 6, name: '', error: 'no key' },
    ]);
  });

  it('has no errors when nothing was skipped', async () => {
    const config = cfg(() => ({ added: 2, updated: 0, skipped: 0 }));
    const res: any = await config.submit([{ serial: 'a' }, { serial: 'b' }],
      { lines: [1, 2], mode: 'add', skipDuplicates: false, onExisting: 'update', emptyCells: 'keep' });
    expect(res.result.errors).toEqual([]);
  });
});
