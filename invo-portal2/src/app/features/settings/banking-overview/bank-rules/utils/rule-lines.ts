import { CsvRow } from '../../match-overlay/models/match-overlay.types';
import { toMinor } from '../../match-overlay/utils/match-overlay.money';
import type { StatementLine } from '../../create-entry/models/create-entry.types';
import { RuleSubject } from '../models/bank-rules.types';

/**
 * The lines of the CURRENT statement as the rules read them. `subjects[i]` is one statement line; `notInBooks[i]` says whether it is
 * still on the "Not in books" list (nothing created for it yet). The rows are turned into lines by the SAME function Create entry
 * uses for its own list (`toLine`), so nothing is parsed again here.
 */
export interface RuleLinesSnapshot {
  subjects: RuleSubject[];
  notInBooks: boolean[];
}

export const EMPTY_LINES: RuleLinesSnapshot = { subjects: [], notInBooks: [] };

/** A Create entry line as a rule subject: its description, its size in minor units and its statement side. */
export function subjectOf(line: StatementLine, dp: number): RuleSubject {
  return {
    description: line.description ?? '',
    ...(line.reference ? { reference: line.reference } : {}),   // only when the line has one: a line without keeps the shape it always had
    minor: toMinor(line.amount, dp),
    side: line.direction === 'in' ? 'credit' : line.direction === 'out' ? 'debit' : null,
  };
}

/** Whether two snapshots are the same for every field a rule or the preview reads (so a re-publication changes nothing). */
export function sameSnapshot(a: RuleLinesSnapshot, b: RuleLinesSnapshot): boolean {
  if (a === b) return true;
  if (a.subjects.length !== b.subjects.length) return false;
  return a.subjects.every((x, i) => {
    const y = b.subjects[i];
    return x.description === y.description && x.reference === y.reference && x.minor === y.minor && x.side === y.side
      && a.notInBooks[i] === b.notInBooks[i];
  });
}

export interface RuleLinesSource {
  /** The final result: matched pairs (a row can repeat in a 1:n group) and the unmatched statement rows. */
  result: { matched: readonly { file1: CsvRow }[]; unmatchedFile1: readonly CsvRow[] } | null | undefined;
  /** The statement rows that are still "not in books" (the Create entry list without the ones already created). */
  notInBooksRows: ReadonlySet<CsvRow> | null;
  /** Create entry's own row-to-line function. */
  toLine: (row: CsvRow) => StatementLine;
  dp: number;
}

export function collectRuleLines(src: RuleLinesSource): RuleLinesSnapshot {
  if (!src.result) return EMPTY_LINES;
  const seen = new Set<CsvRow>();
  const subjects: RuleSubject[] = [];
  const notInBooks: boolean[] = [];
  const add = (row: CsvRow) => {
    if (seen.has(row)) return;
    seen.add(row);
    subjects.push(subjectOf(src.toLine(row), src.dp));
    notInBooks.push(!!src.notInBooksRows?.has(row));
  };
  for (const p of src.result.matched) add(p.file1);
  for (const row of src.result.unmatchedFile1) add(row);
  return { subjects, notInBooks };
}
