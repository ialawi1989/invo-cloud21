import type { CreateEntryPrefill } from '../../create-entry/models/create-entry.types';
import { BankRule } from '../models/bank-rules.types';

/**
 * A saved rule as the suggestion handed to the Create entry dialog. Nothing is computed from the statement line: the description is the
 * rule's fixed text or null (keep the statement's own), and VAT is only ever passed for an Expense.
 */
export function prefillOf(rule: BankRule): CreateEntryPrefill {
  return {
    type: rule.action.type,
    offsetAccountId: rule.action.offsetAccount.id,
    offsetAccountName: rule.action.offsetAccount.name,
    description: rule.action.description,
    vatTaxId: rule.action.type === 'expense' ? rule.action.vatTaxId : null,
    ruleName: rule.name,
  };
}
