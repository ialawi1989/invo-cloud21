import { ImportErrorItem, ImportSectionCounts, ImportSubmitResult, ImportSummaryCounts } from '../models/import-wizard.types';

/**
 * Maps the backend's shared import result (`ImportResult.toData()` in
 * InvoCloudBack: created / updated / skipped / failed / errors / sections) to what
 * the wizard shows. Every import config should end with this so errors and counts
 * look and behave the same everywhere.
 *
 * `total` is the number of rows sent. When the backend reports no `failed`, the
 * length of `errors` is used.
 */
export function toImportResult(
  res: any,
  total: number,
  sectionLabels: Record<string, string> = {},
  /** `opts.lines` from the wizard: the file line of each submitted row. Error rows (positions in the
   *  request) are mapped back to it, so "row 7" is row 7 of the user's file. */
  lines?: number[],
): ImportSubmitResult {
  if (!res?.success) return { ok: false, msg: res?.msg };
  const d = res.data ?? {};
  const errors: ImportErrorItem[] = (d.errors ?? []).map((e: any) => ({
    row: e.row != null && lines?.[e.row - 1] != null ? lines[e.row - 1] : (e.row ?? undefined),
    name: e.name ?? e.productName ?? '',
    error: e.error ?? '',
    section: e.section ?? undefined,
  }));
  const created = Number(d.created ?? 0);
  const updated = Number(d.updated ?? 0);
  const sections: ImportSectionCounts[] | undefined = d.sections?.length
    ? d.sections.map((s: any) => ({
        key: s.key, label: sectionLabels[s.key] ?? s.key,
        created: s.created ?? 0, updated: s.updated ?? 0, skipped: s.skipped ?? 0, failed: s.failed ?? 0,
      }))
    : undefined;
  const result: ImportSummaryCounts = {
    total,
    created,
    updated,
    successful: created + updated,
    failed: Number(d.failed ?? errors.length),
    skipped: Number(d.skipped ?? 0),
    errors,
    sections,
  };
  return { ok: true, result };
}

/** CSV text of the errors (Row, Name, Section, Reason) for the Done step's download. */
export function importErrorsToCsv(errors: ImportErrorItem[]): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [['Row', 'Name', 'Section', 'Reason'], ...errors.map(e => [e.row ?? '', e.name, e.section ?? '', e.error])]
    .map(r => r.map(q).join(','))
    .join('\n');
}
