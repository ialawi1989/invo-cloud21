import { inject } from '@angular/core';

import { BankRulesApi } from '../services/bank-rules-api.service';
import type { RulesScope } from './bank-rules.store';
import { ServerRulesStore } from './server-rules-store';

/** The hosts' rules store: saved on the server. Call it where `inject()` works (a field initialiser). */
export function createRulesStore(opts: { scope: () => RulesScope; dp: () => number }): ServerRulesStore {
  const api = inject(BankRulesApi);
  return new ServerRulesStore({ ...opts, api });
}
