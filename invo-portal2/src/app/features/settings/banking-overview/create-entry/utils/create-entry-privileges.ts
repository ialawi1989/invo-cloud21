import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';

import { EntryPrivileges } from '../models/create-entry.types';

/**
 * Which entry types the signed-in user may create here. Each type uses the "add" privilege it already has on its own
 * screen, plus the reconciliation screen's own `view` privilege. No new privilege exists.
 *
 * This is a UI gate only: the reconciliation routes and the four create endpoints carry no server-side privilege
 * middleware, so any authenticated employee can call them directly.
 */
export function entryPrivileges(privilege: Pick<PrivilegeService, 'check'>): EntryPrivileges {
  const canView = privilege.check('reconciliationSecurity.actions.view.access');
  return {
    expense: canView && privilege.check('expenseSecurity.actions.add.access'),
    journal: canView && privilege.check('manualJournalSecurity.actions.add.access'),
    customerPayment: canView && privilege.check('invoicePaymentsSecurity.actions.add.access'),
    supplierPayment: canView && privilege.check('billingPaymentsSecurity.actions.add.access'),
  };
}
