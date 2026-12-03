import { Injector } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { CompanyService } from '@core/auth/services/company.service';
import { ImportSubmitOptions, ImportWizardConfig } from '@shared/components/import-wizard/models/import-wizard.types';
import { toImportResult } from '@shared/components/import-wizard/utils/import-result';

const K = 'SETTINGS.IMPORT_FROM_INVO';

/** Backup key → [i18n label, result section key]. Order = the order shown in the wizard. */
const SECTIONS: { json: string; section: string }[] = [
  { json: 'MenuItems',      section: 'products' },
  { json: 'MenuModifiers',  section: 'options' },
  { json: 'MenuCategories', section: 'categories' },
  { json: 'MenuTypes',      section: 'menus' },
  { json: 'DineInSections', section: 'dineIn' },
  { json: 'Customers',      section: 'customers' },
  { json: 'Employees',      section: 'employees' },
  { json: 'Surcharges',     section: 'surcharges' },
  { json: 'Discounts',      section: 'discounts' },
  { json: 'Price_Labels',   section: 'priceLabels' },
];

const labelKey = (section: string) => `${K}.SECTION.${section}`;
const SECTION_LABELS = Object.fromEntries(SECTIONS.map(s => [s.section, labelKey(s.section)]));

/**
 * `<app-import-wizard>` config for an Invo `.invobk` backup. Same wizard as the product
 * import: Upload → Preview (what the file contains) → Options (existing records) → Review
 * (server dry run) → Import → Done (created / updated / skipped / failed per part, plus
 * every record that was not imported and why).
 *
 * The wizard's row-based fields (`columns`, `templateRows`, `submit`) are unused in
 * file-source mode; they are only there because the config type requires them.
 */
export function buildInvoImportConfig(injector: Injector): ImportWizardConfig {
  const company = injector.get(CompanyService);
  const translate = injector.get(TranslateService);

  const send = async (file: File, opts: ImportSubmitOptions, dryRun: boolean, total: number) => {
    const res = await company.importCompanyData(file, { dryRun, onExisting: opts.onExisting });
    return toImportResult(res, total, SECTION_LABELS);
  };
  let fileTotal = 0;

  return {
    title: 'SETTINGS.ITEMS.IMPORT_FROM_INVO',
    hint: `${K}.LABEL`,

    columns: [],
    templateRows: [[]],
    templateName: 'invo-import',
    submit: async () => ({ ok: false, msg: 'Not used in file mode.' }),

    fileSource: {
      accept: '.invobk',
      extension: '.invobk',
      dropTitle: `${K}.DROP_TITLE`,
      dropHint: `${K}.DROP_HINT`,
      inspect: async (file) => {
        let json: any;
        try {
          json = JSON.parse(await file.text());
        } catch {
          // A cut-off or hand-edited file: say so now, not after the upload.
          throw new Error(translate.instant(`${K}.ERR_INVALID_FILE`));
        }
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
          throw new Error(translate.instant(`${K}.ERR_INVALID_FILE`));
        }
        const sections = SECTIONS.map(s => ({
          label: labelKey(s.section),
          count: Array.isArray(json[s.json]) ? json[s.json].length : 0,
        }));
        fileTotal = sections.reduce((n, s) => n + s.count, 0);
        if (fileTotal === 0) throw new Error(translate.instant(`${K}.ERR_NOTHING_TO_IMPORT`));
        return { sections };
      },
    },

    existing: { default: 'update', label: `${K}.EXISTING_TITLE` },

    checkFile:  (file, opts) => send(file, opts, true,  fileTotal),
    submitFile: (file, opts) => send(file, opts, false, fileTotal),
  };
}
