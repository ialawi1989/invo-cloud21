import type { DocumentTemplate } from '../../settings/document-builder/services/document-template.types';
import { barcodeSvg } from '../../settings/document-builder/report-engine/utils/code-svg.utils';
import type { InventoryRequestPrintOptions } from '../models/inventory-request-print.model';

/** A scannable Code 128 (bars + digits) as an `<img>` source; '' when the product has no barcode. */
export function barcodeDataUrl(value: string): string {
  if (!value) return '';
  let svg = barcodeSvg(value, 'code128');
  // `outerHTML` omits the namespace, which a standalone SVG image requires.
  if (!svg.includes('xmlns=')) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * The purchase-order template adjusted for a request print. The template's own barcode badge / column are
 * switched off because the print option draws the barcode itself. With an option on, the paper must be the
 * Classic one with its product column: that is the only layout that draws the image and barcode.
 */
export function withRequestPrintOptions(t: DocumentTemplate, o: InventoryRequestPrintOptions): DocumentTemplate {
  const wanted = o.barcode || o.image;
  const table: any = t.tableCustomization ?? {};
  const details: any = t.transactionalDetailsCustomization ?? {};
  return {
    ...t,
    renderMode: wanted ? 'classic' : t.renderMode,
    tableCustomization: {
      ...table,
      barcode: { ...table.barcode, show: false },
      ...(wanted && table.product ? { product: { ...table.product, show: true } } : {}),
    },
    transactionalDetailsCustomization: { ...details, barcode: { ...details.barcode, show: false } },
  } as DocumentTemplate;
}
