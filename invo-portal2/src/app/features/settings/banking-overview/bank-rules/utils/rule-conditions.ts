import { BankRule, RuleMode } from '../models/bank-rules.types';
import { parseWords } from './bank-rules.words';

/** One condition of a rule as it is shown: which line field it reads, its mode, and its words (contains) or its single pattern. */
export interface ShownCondition {
  field: 'DESCRIPTION' | 'REFERENCE';
  mode: RuleMode;
  items: string[];
}

const itemsOf = (mode: RuleMode, text: string): string[] => (mode === 'pattern' ? [text] : parseWords(text));

/** Text isolated from its surroundings (first-strong isolate), for a plain string such as a tooltip that has no element to put dir="auto" on. */
export const isolated = (s: string): string => String.fromCharCode(0x2068) + s + String.fromCharCode(0x2069);

/** The conditions a rule has (the description's, then the reference's), for the list, the tooltip and the preview. */
export function conditionsOf(rule: BankRule): ShownCondition[] {
  const m = rule.match;
  const out: ShownCondition[] = [];
  if (m.text) out.push({ field: 'DESCRIPTION', mode: m.mode, items: itemsOf(m.mode, m.text) });
  if (m.reference?.text) out.push({ field: 'REFERENCE', mode: m.reference.mode, items: itemsOf(m.reference.mode, m.reference.text) });
  return out;
}
