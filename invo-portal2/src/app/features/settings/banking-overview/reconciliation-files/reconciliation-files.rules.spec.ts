import { describe, it, expect } from 'vitest';
import { CLIENT_MAX_BYTES, extensionOf, isStorableStatement, keepFileState, precheck } from './reconciliation-files.rules';

describe('reconciliation-files rules', () => {
  it('the extension is what follows the LAST dot, lower case', () => {
    expect(extensionOf('Statement.CSV')).toBe('csv');
    expect(extensionOf('a.b.xlsx')).toBe('xlsx');
    expect(extensionOf('noext')).toBe('');
    expect(extensionOf('trailing.')).toBe('');
  });

  it('statement types: csv tsv txt sta mt940 940 xlsx xls ods; never xlsm', () => {
    for (const n of ['a.csv', 'a.tsv', 'a.txt', 'a.sta', 'a.mt940', 'a.940', 'a.xlsx', 'a.xls', 'a.ods']) expect(isStorableStatement(n)).toBe(true);
    expect(isStorableStatement('a.xlsm')).toBe(false);
    expect(isStorableStatement('a.exe')).toBe(false);
    expect(isStorableStatement('a')).toBe(false);
  });

  it('attachment types differ from statement types', () => {
    for (const n of ['a.pdf', 'a.jpg', 'a.jpeg', 'a.png', 'a.webp', 'a.heic', 'a.tiff', 'a.tif']) expect(precheck({ name: n, size: 5 }, 'attachment')).toBeNull();
    expect(precheck({ name: 'a.csv', size: 5 }, 'attachment')).toBe('TYPE');
    expect(precheck({ name: 'a.pdf', size: 5 }, 'statement')).toBe('TYPE');
  });

  it('empty and oversized files are refused; exactly 10 MB is allowed', () => {
    expect(precheck({ name: 'a.csv', size: 0 }, 'statement')).toBe('EMPTY');
    expect(precheck({ name: 'a.csv', size: CLIENT_MAX_BYTES }, 'statement')).toBeNull();
    expect(precheck({ name: 'a.csv', size: CLIENT_MAX_BYTES + 1 }, 'statement')).toBe('SIZE');
  });

  describe('Keep the statement file', () => {
    it('a storable statement: enabled, kept while ticked', () => {
      expect(keepFileState({ name: 'a.csv', size: 10 }, true)).toEqual({ enabled: true, willKeep: true, reason: null });
      expect(keepFileState({ name: 'a.csv', size: 10 }, false)).toEqual({ enabled: true, willKeep: false, reason: null });
    });
    it('a type that cannot be stored: disabled, NEVER kept, even if wanted', () => {
      expect(keepFileState({ name: 'a.xlsm', size: 10 }, true)).toEqual({ enabled: false, willKeep: false, reason: 'TYPE' });
    });
    it('too large / empty / no file: disabled with its own reason', () => {
      expect(keepFileState({ name: 'a.csv', size: CLIENT_MAX_BYTES + 1 }, true)).toMatchObject({ enabled: false, willKeep: false, reason: 'SIZE' });
      expect(keepFileState({ name: 'a.csv', size: 0 }, true)).toMatchObject({ enabled: false, reason: 'EMPTY' });
      expect(keepFileState(null, true)).toEqual({ enabled: false, willKeep: false, reason: 'NO_FILE' });
    });
  });
});
