import { TranslateService } from '@ngx-translate/core';

import { ImportRow, ImportSubmitOptions, ImportWizardConfig } from '@shared/components/import-wizard/models/import-wizard.types';
import { toImportResult } from '@shared/components/import-wizard/utils/import-result';

import { PriceLabelService } from '../../services/price-label.service';

/**
 * Builds the `<app-import-wizard>` config for a Price Label.
 *
 * Shared between the list-row import action and the in-form Import
 * header button so both surfaces feed the same validator, columns,
 * and template — change the schema in one place and both flows stay
 * in lockstep.
 *
 * Pre-flight runs the bulk-progress gate again at submit time, so a
 * job started concurrently between the open-side check and submit
 * gets caught. The three modes (add/update, override, add only) are
 * the "existing records" choice, so the Options step shows them
 * instead of the generic Update/Skip toggle.
 */
export function buildPriceLabelImportConfig(
  args: {
    id:        string;
    name:      string;
    service:   PriceLabelService;
    translate: TranslateService;
  },
): ImportWizardConfig {
  const { id, name, service, translate } = args;

  const send = async (rows: ImportRow[], opts: ImportSubmitOptions, dryRun: boolean) => {
    const products = rows.map(r => ({ price: Number(r['price']), barcode: r['barcode'] }));
    const res = await service.importPriceLabel({
      id, name, products, mode: opts.mode,
      onExisting: opts.mode === 'add_only' ? 'skip' : 'update', dryRun,
    });
    return toImportResult(res, rows.length, {}, opts.lines);
  };

  return {
    title: translate.instant('PRICE_LABEL.IMPORT.TITLE'),
    hint:  'PRICE_LABEL.IMPORT.HINT',
    scope: { label: 'PRICE_LABEL.IMPORT.SCOPE', value: name },
    columns: [
      { key: 'price',   label: 'PRICE_LABEL.IMPORT.PRICE' },
      { key: 'barcode', label: 'PRICE_LABEL.IMPORT.BARCODE' },
    ],
    templateRows: [['price', 'barcode'], [10, '5644571312054']],
    templateName: 'price-label-template',
    validate: (cells) => {
      const errs: string[] = [];
      if (!Number.isFinite(Number(cells['price']))) {
        errs.push(translate.instant('PRICE_LABEL.IMPORT.ERR_INVALID_PRICE'));
      }
      if (!cells['barcode']) {
        errs.push(translate.instant('PRICE_LABEL.IMPORT.ERR_MISSING_BARCODE'));
      }
      return { errors: errs };
    },
    duplicateKey: (cells) => cells['barcode'] ?? '',
    notes: {
      sections: [
        {
          title: 'COMMON.IMPORT_WIZARD.REQUIRED_FIELDS',
          items: [
            'PRICE_LABEL.IMPORT.REQ_FIELD_PRICE',
            'PRICE_LABEL.IMPORT.REQ_FIELD_BARCODE',
            'PRICE_LABEL.IMPORT.REQ_FIELD_HEADER',
          ],
        },
        {
          title: 'COMMON.IMPORT_WIZARD.IMPORT_MODES',
          items: [
            'PRICE_LABEL.IMPORT.MODE_HINT_ADD_UPDATE',
            'PRICE_LABEL.IMPORT.MODE_HINT_OVERRIDE',
            'PRICE_LABEL.IMPORT.MODE_HINT_ADD_ONLY',
          ],
        },
      ],
      tip: 'PRICE_LABEL.IMPORT.TIP',
    },
    modes: [
      {
        value:       'add_update',
        label:       'PRICE_LABEL.IMPORT.MODE_ADD_UPDATE',
        description: 'PRICE_LABEL.IMPORT.MODE_ADD_UPDATE_DESC',
      },
      {
        value:       'override',
        label:       'PRICE_LABEL.IMPORT.MODE_OVERRIDE',
        description: 'PRICE_LABEL.IMPORT.MODE_OVERRIDE_DESC',
        warn:        true,
      },
      {
        value:       'add_only',
        label:       'PRICE_LABEL.IMPORT.MODE_ADD_ONLY',
        description: 'PRICE_LABEL.IMPORT.MODE_ADD_ONLY_DESC',
      },
    ],
    defaultMode: 'add_update',
    preflight: async () => {
      const p = await service.getBulkImportProgress(id);
      return p && !p.success ? (p.msg || null) : null;
    },
    // Server dry run: which barcodes exist, which would be created / updated / skipped, and which
    // rows fail and why. `add_only` is applied by the server (it leaves existing overrides alone).
    check:  async (rows, opts) => send(rows, opts, true),
    submit: async (rows, opts) => send(rows, opts, false),
  };
}

/**
 * Builds the `<app-import-wizard>` config for the **options** side
 * of a Price Label.
 *
 * Keyed by the option's display **name** rather than its id —
 * users see names in the UI (e.g. "Small / Medium / Large"); the
 * id is opaque. The server resolves name → optionId at submit
 * time.
 *
 * Note: option names within an option group are expected to be
 * unique. If two options across different groups share a name,
 * the server picks one (first match) — surface that as a backend
 * concern, not a wizard concern.
 *
 * Modes, notes, the Review dry run and `add_only` (enforced by the
 * server) work the same way as the products config; the only
 * differences are the columns and the service endpoints
 * (`importPriceLabelOptions` + `getBulkOptionsImportProgress`).
 */
export function buildPriceLabelOptionImportConfig(
  args: {
    id:        string;
    name:      string;
    service:   PriceLabelService;
    translate: TranslateService;
  },
): ImportWizardConfig {
  const { id, name, service, translate } = args;

  // Same notion of "the same name" as the server (trimmed, case-insensitive).
  const norm = (s: string) => s.trim().toLowerCase();

  const send = async (rows: ImportRow[], opts: ImportSubmitOptions, dryRun: boolean) => {
    const options = rows.map(r => ({ price: Number(r['price']), name: r['name'] }));
    const res = await service.importPriceLabelOptions({
      id, name, options, mode: opts.mode,
      onExisting: opts.mode === 'add_only' ? 'skip' : 'update', dryRun,
    });
    return toImportResult(res, rows.length, {}, opts.lines);
  };

  return {
    title: translate.instant('PRICE_LABEL.IMPORT.TITLE_OPTIONS'),
    hint:  'PRICE_LABEL.IMPORT.HINT_OPTIONS',
    scope: { label: 'PRICE_LABEL.IMPORT.SCOPE', value: name },
    columns: [
      { key: 'price', label: 'PRICE_LABEL.IMPORT.PRICE' },
      { key: 'name',  label: 'PRICE_LABEL.IMPORT.OPTION_NAME' },
    ],
    templateRows: [['price', 'name'], [10, 'Small']],
    templateName: 'price-label-options-template',
    validate: (cells) => {
      const errs: string[] = [];
      if (!Number.isFinite(Number(cells['price']))) {
        errs.push(translate.instant('PRICE_LABEL.IMPORT.ERR_INVALID_PRICE'));
      }
      if (!cells['name']) {
        errs.push(translate.instant('PRICE_LABEL.IMPORT.ERR_MISSING_OPTION_NAME'));
      }
      return { errors: errs };
    },
    duplicateKey: (cells) => norm(cells['name'] ?? ''),
    notes: {
      sections: [
        {
          title: 'COMMON.IMPORT_WIZARD.REQUIRED_FIELDS',
          items: [
            'PRICE_LABEL.IMPORT.REQ_FIELD_PRICE',
            'PRICE_LABEL.IMPORT.REQ_FIELD_OPTION_NAME',
            'PRICE_LABEL.IMPORT.REQ_FIELD_HEADER_OPTIONS',
          ],
        },
        {
          title: 'COMMON.IMPORT_WIZARD.IMPORT_MODES',
          items: [
            'PRICE_LABEL.IMPORT.MODE_HINT_ADD_UPDATE',
            'PRICE_LABEL.IMPORT.MODE_HINT_OVERRIDE',
            'PRICE_LABEL.IMPORT.MODE_HINT_ADD_ONLY',
          ],
        },
      ],
      tip: 'PRICE_LABEL.IMPORT.TIP',
    },
    modes: [
      {
        value:       'add_update',
        label:       'PRICE_LABEL.IMPORT.MODE_ADD_UPDATE',
        description: 'PRICE_LABEL.IMPORT.MODE_ADD_UPDATE_DESC',
      },
      {
        value:       'override',
        label:       'PRICE_LABEL.IMPORT.MODE_OVERRIDE',
        description: 'PRICE_LABEL.IMPORT.MODE_OVERRIDE_DESC',
        warn:        true,
      },
      {
        value:       'add_only',
        label:       'PRICE_LABEL.IMPORT.MODE_ADD_ONLY',
        description: 'PRICE_LABEL.IMPORT.MODE_ADD_ONLY_DESC',
      },
    ],
    defaultMode: 'add_update',
    preflight: async () => {
      const p = await service.getBulkOptionsImportProgress(id);
      return p && !p.success ? (p.msg || null) : null;
    },
    check:  async (rows, opts) => send(rows, opts, true),
    submit: async (rows, opts) => send(rows, opts, false),
  };
}
