import { TranslateService } from '@ngx-translate/core';

import { ImportWizardConfig, ImportRow, ImportSubmitOptions } from '@shared/components/import-wizard/models/import-wizard.types';
import { toImportResult } from '@shared/components/import-wizard/utils/import-result';

import { OptionService, OptionImportRow } from '../../../services/option.service';

/** Spreadsheet truthy spellings the legacy importer accepted. */
const TRUTHY = new Set(['yes', 'y', 'true', '1']);
const toBool = (v: string | undefined): boolean => TRUTHY.has(String(v ?? '').trim().toLowerCase());
/** Blank → null, so the server can tell "empty cell" from "no" / 0. */
const toOptionalBool = (v: string | undefined): boolean | null => (String(v ?? '').trim() === '' ? null : toBool(v));
const toOptionalNum = (v: string | undefined): number | null => {
  const s = String(v ?? '').trim();
  return s === '' ? null : (Number.isFinite(Number(s)) ? Number(s) : null);
};

/**
 * Builds the `<app-import-wizard>` config for product Options.
 *
 * Column order matches the legacy `product-options-template` so sheets
 * exported from the old app import unchanged: name, display name, kitchen
 * name, isMultiple, isVisible, price, then the en/ar name translations.
 *
 * Existing options are matched by name. The Options step offers "Update them /
 * Skip them" and "Empty cells: Keep / Clear"; the Review step is a server dry run
 * (`options.dryRun`) that reports what would be created / updated and which rows
 * cannot be imported and why.
 */
export function buildOptionImportConfig(args: {
  service: OptionService;
  translate: TranslateService;
}): ImportWizardConfig {
  const { service, translate } = args;

  /** One request for the dry run and the real import. */
  const send = async (rows: ImportRow[], opts: ImportSubmitOptions, dryRun: boolean) => {
    const payload: OptionImportRow[] = rows.map((r) => {
      const price = toOptionalNum(r['price']);
      return {
        name: (r['name'] ?? '').trim(),
        displayName: (r['displayName'] ?? '').trim(),
        kitchenName: (r['kitchenName'] ?? '').trim(),
        isMultiple: toOptionalBool(r['isMultiple']),
        isVisible: toOptionalBool(r['isVisible']),
        price,
        defaultPrice: price,
        translation: {
          name: {
            en: (r['nameEn'] ?? '').trim(),
            ar: (r['nameAr'] ?? '').trim(),
          },
        },
      };
    });
    const res = await service.importOptions(payload, { onExisting: opts.onExisting, emptyCells: opts.emptyCells, dryRun });
    return toImportResult(res, rows.length, {}, opts.lines);
  };

  return {
    title: 'PRODUCTS.OPTIONS.IMPORT.TITLE',
    hint: 'PRODUCTS.OPTIONS.IMPORT.HINT',
    columns: [
      { key: 'name', label: 'PRODUCTS.OPTIONS.IMPORT.COL_NAME' },
      { key: 'displayName', label: 'PRODUCTS.OPTIONS.IMPORT.COL_DISPLAY_NAME' },
      { key: 'kitchenName', label: 'PRODUCTS.OPTIONS.IMPORT.COL_KITCHEN_NAME' },
      { key: 'isMultiple', label: 'PRODUCTS.OPTIONS.IMPORT.COL_IS_MULTIPLE' },
      { key: 'isVisible', label: 'PRODUCTS.OPTIONS.IMPORT.COL_IS_VISIBLE' },
      { key: 'price', label: 'PRODUCTS.OPTIONS.IMPORT.COL_PRICE' },
      { key: 'nameEn', label: 'PRODUCTS.OPTIONS.IMPORT.COL_NAME_EN' },
      { key: 'nameAr', label: 'PRODUCTS.OPTIONS.IMPORT.COL_NAME_AR' },
    ],
    templateRows: [
      ['Option Name', 'Display Name', 'Kitchen Name', 'Is Multiple', 'Is Visible', 'Price', 'English Name', 'Arabic Name'],
      ['Earl Grey Blue', 'Earl Grey Blue', 'Earl Grey Blue Option', 'yes', 'yes', 10, 'Earl Grey Blue', 'إيرل جراي بلو'],
    ],
    templateName: 'product-options-template',
    validate: (cells: ImportRow) => {
      const errors: string[] = [];
      if (!cells['name']?.trim()) {
        errors.push(translate.instant('PRODUCTS.OPTIONS.IMPORT.ERR_MISSING_NAME'));
      }
      const price = cells['price'];
      if (price !== undefined && price !== '' && !Number.isFinite(Number(price))) {
        errors.push(translate.instant('PRODUCTS.OPTIONS.IMPORT.ERR_INVALID_PRICE'));
      }
      return { errors };
    },
    duplicateKey: (cells) => (cells['name'] ?? '').trim().toLowerCase(),
    notes: {
      sections: [
        {
          title: 'COMMON.IMPORT_WIZARD.REQUIRED_FIELDS',
          items: [
            'PRODUCTS.OPTIONS.IMPORT.REQ_FIELD_NAME',
            'PRODUCTS.OPTIONS.IMPORT.REQ_FIELD_FLAGS',
            'PRODUCTS.OPTIONS.IMPORT.REQ_FIELD_HEADER',
          ],
        },
      ],
      tip: 'PRODUCTS.OPTIONS.IMPORT.TIP',
    },
    preflight: async () => {
      const p = await service.getBulkImportProgress();
      // Inverted contract: success === "nothing running, go ahead".
      return p && !p.success ? (p.msg || null) : null;
    },
    existing: { default: 'update', emptyCells: true },
    check: (rows, opts) => send(rows, opts, true),
    submit: (rows, opts) => send(rows, opts, false),
  };
}
