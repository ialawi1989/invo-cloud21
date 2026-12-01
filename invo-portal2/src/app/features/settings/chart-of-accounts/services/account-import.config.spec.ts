import { describe, expect, it } from 'vitest';
import { mapAccountImportResult } from './account-import.config';

describe('mapAccountImportResult', () => {
  it('turns the server row (position in what was sent) back into the file row', () => {
    const r = mapAccountImportResult(
      { created: 3, updated: 1, errors: [{ row: 2, name: 'Cash', error: 'Account Code Already Used' }] },
      [2, 5, 9],
    );
    expect(r.ready).toBe(4);
    expect(r.failed).toEqual([{ row: 5, ref: 'Cash', reason: 'Account Code Already Used' }]);
  });

  it('tolerates an empty answer', () => {
    expect(mapAccountImportResult(undefined, [])).toEqual({ ready: 0, failed: [] });
  });
});
