import { ImportSummaryCounts } from '@shared/components/import-wizard/models/import-wizard.types';
import { CoveredAddressRow } from './covered-address.types';

export type CoveredAddressImportMode = 'add_update' | 'override' | 'add_only' | string;

const keyOf = (r: { address: string }) => r.address.trim().toLowerCase();

/**
 * Merges the imported rows into the rows already on the page, by address (case-insensitive).
 *   override   - the file replaces everything
 *   add_only   - rows whose address is already covered are left as they are
 *   add_update - an address already covered is updated from the file (default)
 * Pure: the caller stages `merged` and shows `counts`, so the Review step can call it without staging.
 */
export function mergeCoveredAddresses(
  existing: CoveredAddressRow[],
  incoming: CoveredAddressRow[],
  mode: CoveredAddressImportMode,
): { merged: CoveredAddressRow[]; counts: ImportSummaryCounts } {
  let created = 0, updated = 0, skipped = 0;
  let merged: CoveredAddressRow[];

  switch (mode) {
    case 'override': {
      merged = incoming;
      created = incoming.length;
      break;
    }
    case 'add_only': {
      const taken = new Set<string>(existing.map(keyOf));
      const fresh = incoming.filter(r => !taken.has(keyOf(r)));
      skipped = incoming.length - fresh.length;
      created = fresh.length;
      merged = [...existing, ...fresh];
      break;
    }
    case 'add_update':
    default: {
      const map = new Map<string, CoveredAddressRow>();
      for (const r of existing) map.set(keyOf(r), r);
      for (const r of incoming) {
        if (map.has(keyOf(r))) updated++;
        else created++;
        map.set(keyOf(r), r);
      }
      merged = Array.from(map.values());
      break;
    }
  }

  return {
    merged,
    counts: {
      total: incoming.length,
      created,
      updated,
      successful: created + updated,
      failed: 0,
      skipped,
      errors: [],
    },
  };
}
