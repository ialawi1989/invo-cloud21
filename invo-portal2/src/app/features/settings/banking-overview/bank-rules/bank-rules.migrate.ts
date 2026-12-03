import { own } from './bank-rules.validate';
import { escapeWord } from './bank-rules.words';

// ────────────────────────────────────────────────────────────────────
// Schema v1 -> v2 (Phase 4B). Lossless and pure: a v1 rule becomes a v2 rule that matches exactly the same lines.
//   - every field is kept (id, name, enabled, side, amounts, action, timestamps);
//   - a 'contains' text becomes ONE word: its backslashes and pipes are escaped, so a v1 text that happens to contain a | still looks
//     for that literal | and is not split into several words;
//   - a 'pattern' text is untouched; there is no reference condition (v1 had none, and one found in v1 data is dropped).
// The result is still UNTRUSTED input: the validator rebuilds it like any other rule. Nothing here reads or writes storage.
// ────────────────────────────────────────────────────────────────────

const isPlainObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A copy of an object's OWN enumerable properties, except one key. */
function without(obj: Record<string, unknown>, skip: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(obj)) if (k !== skip) Object.defineProperty(out, k, { value: obj[k], enumerable: true, writable: true, configurable: true });
  return out;
}

/** One stored or imported v1 rule as a v2 rule. Anything that is not a rule-shaped object is returned as it is (the validator refuses it). */
export function upgradeRuleV1(raw: unknown): unknown {
  if (!isPlainObject(raw)) return raw;
  const match = own(raw, 'match');
  if (!isPlainObject(match)) return raw;
  const mode = own(match, 'mode');
  const text = own(match, 'text');
  const upgraded = without(match, 'reference');
  if (mode === 'contains' && typeof text === 'string') upgraded['text'] = escapeWord(text);
  const rule = without(raw, 'match');
  rule['match'] = upgraded;
  return rule;
}
