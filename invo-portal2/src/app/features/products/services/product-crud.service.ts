import { Injectable, inject } from '@angular/core';
import { ApiService } from '../../../core/http';
import { ModalService } from '@shared/modal/services/modal.service';
import {
  PrintLabelModalComponent,
  PrintLabelModalData,
} from '../components/print-label-modal/print-label-modal.component';

/**
 * Payload shape for `accounts/saveManualAdjustmentMovement`. Mirrors the
 * wire format from the old project verbatim — field names + server typo
 * (`inventoryMovmentDate`) included.
 */
export interface ManualAdjustmentLine {
  id: string;
  productId: string;
  /** New unit cost when `adjustmentType === 'unitCost adjustment'`. */
  cost?: number;
  /** Old unit cost — preserved for audit trail. */
  currentCost?: number;
  /** Existing on-hand BEFORE the adjustment (server populates display). */
  currentOnHand?: number;
  /** New on-hand value the user typed (for `onHand adjustment`). */
  tempQty?: number;
  /** Delta from currentOnHand to tempQty — backend applies this to stock. */
  qty?: number;
  unitCost?: number;
  [extra: string]: any;
}

export interface ManualAdjustmentMovement {
  id: string;
  /** Server spelling — keep as-is. */
  inventoryMovmentDate: string | null;
  /** Branch scope for the adjustment (required by backend on stock changes). */
  branchId?: string;
  branchName: string;
  employeeId: string;
  employeeName: string;
  /** `"unitCost adjustment"` | `"onHand adjustment"`. */
  adjustmentType: 'unitCost adjustment' | 'onHand adjustment' | string;
  cost: number;
  referenceId: string;
  /** Always `"Manual Adjustment"` for this endpoint. */
  type: 'Manual Adjustment' | string;
  lines: ManualAdjustmentLine[];
  [extra: string]: any;
}

/**
 * Product CRUD Service
 * Handles single-product get/save/delete, serials, batches, import/export,
 * bulk updates, barcode generation.
 */
@Injectable({ providedIn: 'root' })
export class ProductCrudService {
  private api = inject(ApiService);
  private modalService = inject(ModalService);

  // ─── Get single product ────────────────────────────────────

  async getProduct(id: string): Promise<any> {
    return this.api.call(this.api.get(`product/getProduct/${id}`));
  }

  async getProductByBarcode(barcode: string, branchId: string): Promise<any> {
    return this.api.call(this.api.get(`product/getProduct/${barcode}/${branchId}`));
  }

  async cloneProduct(id: string): Promise<any> {
    const product = await this.getProduct(id);
    return {
      ...product,
      id: '',
      name: 'Copy of ' + (product.name ?? ''),
      barcode: '',
      mediaId: null,
      mediaUrl: { defaultUrl: '' },
      productMedia: [],
    };
  }

  // ─── Save ──────────────────────────────────────────────────

  async saveProduct(productInfo: any): Promise<any> {
    // Process branch pricing types
    productInfo.branchProduct?.forEach((branch: any) => {
      if (branch.selectedPricingType === 'buyDownPrice') {
        if (!branch.buyDownQty) branch.selectedPricingType = '';
      } else if (branch.selectedPricingType === 'priceByQty') {
        if (!branch.priceByQty?.length) branch.selectedPricingType = '';
      } else if (branch.selectedPricingType === 'priceBoundary') {
        if (!branch.priceBoundriesFrom || !branch.priceBoundriesTo) branch.selectedPricingType = '';
      }
    });

    const copy: any = { ...productInfo };
    copy.productMedia = copy.productMedia?.map((f: any) => f.id) || [];

    // The dimension unit is a single company-wide setting (ThemeSettings
    // .shippingOptions.dimensionUOM); it rides on the model only for display,
    // so don't persist a per-product copy that could drift from it.
    if (copy.dimension) {
      copy.dimension = {
        length: copy.dimension.length,
        width:  copy.dimension.width,
        height: copy.dimension.height,
      };
    }

    return this.api.request(this.api.post('product/saveProduct', copy));
  }

  // ─── Delete ────────────────────────────────────────────────

  async deleteProduct(id: string): Promise<any> {
    return this.api.request(this.api.delete(`product/deleteProduct/${id}`));
  }

  // ─── Serials & Batches ─────────────────────────────────────

  async getProductSerials(id: string, branchId: string): Promise<any[]> {
    const res = await this.api.request(this.api.get(`product/getProductSerials/${branchId}/${id}`));
    return res?.data ?? [];
  }

  async getProductBatches(id: string, branchId: string): Promise<any[]> {
    const res = await this.api.request(this.api.get(`product/getProductBatches/${branchId}/${id}`));
    return res?.data ?? [];
  }

  // ─── Import / Export ───────────────────────────────────────

  async importProducts(products: any): Promise<any> {
    return this.api.request(this.api.post('product/importProducts', products));
  }

  /**
   * `GET product/exportProducts/:type` streams the file directly
   * (`res.download()` server-side, no JSON envelope) — must be fetched as a
   * blob, not through the JSON-typed `api.get()`. Only `'csv'` is
   * special-cased server-side; anything else (including a typo) silently
   * becomes an `.xlsx` file, so only ever pass `'csv'` or `'xlsx'`.
   */
  async exportProducts(type: 'csv' | 'xlsx'): Promise<void> {
    const blob = await this.api.raw(this.api.getBlob(`product/exportProducts/${type}`));
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `products.${type}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async getBulkImportProgress(): Promise<any> {
    return this.api.request(this.api.get('product/getBulkImportProgress'));
  }

  /**
   * One page/chunk of a Shopify catalogue import. Raw envelope — callers
   * must check `.success` themselves rather than catching, since a
   * "previous import still in progress" conflict comes back as
   * `{ success: false, msg }`, not a network failure.
   */
  async importShopifyProducts(payload: Record<string, any>): Promise<any> {
    return this.api.request(this.api.post('product/importShopifyProducts', payload));
  }

  // ─── Bulk Updates ──────────────────────────────────────────

  async updateBulkPrices(productList: any[]): Promise<any> {
    return this.api.request(this.api.post('product/updateBulkPrices', productList));
  }

  async updateTranslation(productList: any[]): Promise<any> {
    return this.api.request(this.api.post('product/updateTranslation', { list: productList }));
  }

  /**
   * Bulk Tags writes through this same endpoint (shared with the
   * Categories/Translation bulk editors). It replaces `categoryId`,
   * `tags` and `translation` wholesale per row, so every caller must
   * resend the row's *existing* categoryId/translation alongside the
   * changed field — omitting them wipes those columns rather than
   * leaving them untouched.
   */
  async updateBulkCategoryTagsTranslation(
    list: { id: string; categoryId: string | null; tags: string[]; translation: any }[],
  ): Promise<any> {
    return this.api.request(this.api.post('product/updateBulkCategoryTagsTranslation', { list }));
  }

  // ─── Barcode Generation ────────────────────────────────────

  generateRandomEan13(): string {
    let randomNumber = Math.floor(Math.random() * 10000000000000).toString().padStart(13, '0');
    let checkDigit = 0;
    for (let i = 0; i < 12; i++) {
      checkDigit += parseInt(randomNumber[i]) * (i % 2 === 0 ? 1 : 3);
    }
    checkDigit = (10 - (checkDigit % 10)) % 10;
    if (checkDigit !== parseInt(randomNumber[12]) || ['20', '21', '22'].some(p => randomNumber.startsWith(p))) {
      return this.generateRandomEan13();
    }
    return randomNumber;
  }

  /** Opens the Print Label modal — picks any saved label-builder
   *  template, renders a live PNG preview against the product's real
   *  data (token resolution), then prints via popup or downloads as
   *  PNG. Mirrors the legacy InvoCloudFront2 `GenerateBarcodeComponent`
   *  flow but routes through the new modal-service stack.
   *
   *  `type` / `batchOrSerialData` / `branch` are accepted for
   *  backwards-compatibility with the call sites that print
   *  per-batch / per-serial labels (branch-batches, branch-serials);
   *  they're folded into the product blob before resolution so
   *  bindings like `!product.batch` resolve correctly.
   */
  showGenerateBarcode(productInfo: any, type: string = '', batchOrSerialData: any = {}, branch: string = ''): void {
    const product = { ...(productInfo ?? {}) };
    if (type === 'batch') {
      product.barcode    = `${productInfo?.barcode ?? ''}-${batchOrSerialData?.batch ?? ''}`;
      product.batch      = batchOrSerialData?.batch;
      product.unitCost   = batchOrSerialData?.unitCost ?? product.unitCost;
      product.onHand     = batchOrSerialData?.onHand;
      product.expireDate = batchOrSerialData?.expireDate;
      product.printBranch = branch;
    } else if (type === 'serial') {
      product.serial      = batchOrSerialData?.serial;
      product.unitCost    = batchOrSerialData?.unitCost ?? product.unitCost;
      product.printBranch = branch;
    }
    this.modalService.open<PrintLabelModalComponent, PrintLabelModalData, void>(
      PrintLabelModalComponent,
      { size: 'md', data: { product } },
    );
  }

  // ─── Manual adjustment (unit-cost / stock corrections) ─────
  /**
   * Posts a manual adjustment-movement record (endpoint: `accounts/…`).
   *
   * Body shape mirrors the old project exactly — a full movement envelope
   * with a `lines` array that carries the actual adjustment. The `type`
   * `"Manual Adjustment"` and `adjustmentType` `"unitCost adjustment"` are
   * both required discriminators the backend keys off. Note the typo in
   * `inventoryMovmentDate` — preserved to match the server field name.
   */
  async saveManualAdjustmentMovement(body: ManualAdjustmentMovement): Promise<any> {
    return this.api.request(this.api.post('accounts/saveManualAdjustmentMovement', body));
  }

  /**
   * Unit-cost adjustment. Backend signature:
   *   adjustmentType = "unitCost adjustment"
   *   lines[0].currentCost = old cost (audit)
   *   lines[0].cost        = new cost
   */
  buildUnitCostAdjustmentBody(
    productId: string,
    newUnitCost: number,
    opts: { branchId?: string; currentUnitCost?: number } = {},
  ): ManualAdjustmentMovement {
    return {
      id: '',
      inventoryMovmentDate: null,
      branchId: opts.branchId ?? '',
      branchName: '',
      employeeId: '',
      employeeName: '',
      adjustmentType: 'unitCost adjustment',
      cost: 0,
      referenceId: '',
      type: 'Manual Adjustment',
      lines: [
        {
          id: '',
          productId,
          currentCost: Number(opts.currentUnitCost ?? 0),
          cost: Number(newUnitCost) || 0,
        },
      ],
    };
  }

  /**
   * Stock (onHand) adjustment. Backend signature:
   *   adjustmentType = "onHand adjustment"
   *   lines[0].currentOnHand = old qty (audit)
   *   lines[0].tempQty       = new qty the user entered
   *   lines[0].qty           = delta (tempQty - currentOnHand)
   */
  buildStockAdjustmentBody(
    productId: string,
    branchId: string,
    currentOnHand: number,
    newOnHand: number,
  ): ManualAdjustmentMovement {
    const cur = Number(currentOnHand) || 0;
    const next = Number(newOnHand) || 0;
    return {
      id: '',
      inventoryMovmentDate: null,
      branchId,
      branchName: '',
      employeeId: '',
      employeeName: '',
      adjustmentType: 'onHand adjustment',
      cost: 0,
      referenceId: '',
      type: 'Manual Adjustment',
      lines: [
        {
          id: '',
          productId,
          currentOnHand: cur,
          tempQty: next,
          qty: next - cur,
        },
      ],
    };
  }

  // ─── Uniqueness validation (name / barcode) ───────────────
  /**
   * Checks whether a product name is free within the given table. The
   * backend contract returns `{ success: true }` when the name is unique
   * (or unchanged for the current record) and `{ success: false }` when a
   * duplicate exists elsewhere.
   */
  async validateName(params: { tableName: string; id?: string | null; name: string; branchId?: string }): Promise<{ success: boolean; msg?: string }> {
    const res = await this.api.request<any>(this.api.post('company/validateName', {
      tableName: params.tableName,
      id: params.id ?? '',
      name: params.name,
      branchId: params.branchId ?? '',
    }));
    return { success: !!res?.success, msg: res?.msg };
  }

  /**
   * Checks whether a barcode is free. Backend: `product/validateBarcode`.
   * Pass `isMatrix` when validating a matrix-product child so the backend
   * skips the parent-vs-child collision rule.
   */
  async validateBarcode(params: { tableName?: string; productId?: string | null; barcode: string; isMatrix?: boolean }): Promise<{ success: boolean; msg?: string }> {
    const res = await this.api.request<any>(this.api.post('product/validateBarcode', {
      tableName: params.tableName ?? 'product',
      productId: params.productId ?? '',
      barcode: params.barcode,
      ...(params.isMatrix != null ? { isMatrix: params.isMatrix } : {}),
    }));
    return { success: !!res?.success, msg: res?.msg };
  }

  // ─── Helper ────────────────────────────────────────────────

  productMergeInfo(allProducts: any[], currentData: any[]): void {
    if (!allProducts?.length) return;
    currentData.forEach(current => {
      current.items?.forEach((item: any) => {
        const found = allProducts.find((p: any) => p.id === item.productId);
        if (found) item.name = found.name;
      });
    });
  }
}
