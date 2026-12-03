import { Injectable, inject } from '@angular/core';
import { ApiService } from '@core/http/services/api.service';

import { InvoicePayment } from '../../models/invoice-payment.model';

/** Invoice payments API — every endpoint of the legacy `PaymentsService` (same paths / verbs / payloads). */
@Injectable({ providedIn: 'root' })
export class PaymentsService {
  private api = inject(ApiService);

  private async data<T = any>(req: ReturnType<ApiService['get']>, signal?: AbortSignal): Promise<T> {
    return (await this.api.request(req, signal ? { signal } : undefined))?.data as T;
  }

  /** Mutation: envelope on success, the server's error body on HTTP failure (legacy behaviour). */
  private async envelope(req: ReturnType<ApiService['get']>): Promise<any> {
    try {
      return await this.api.request(req);
    } catch (e: any) {
      return e?.error ?? e;
    }
  }

  /**
   * Paged list `{ list, count, pageCount, startIndex, lastIndex, hasNext }`. `count` / `pageCount` stay undefined when the request
   * asked the API to skip them (`skipCount`): the total is then unknown and `hasNext` says whether another page exists.
   */
  async getInvoicePaymentsList(param: any, signal?: AbortSignal): Promise<any> {
    return this.pagedList('accounts/getInvoicePaymentsList', param, signal);
  }

  /** Failed E-Invoice / online payments — same paging and filter payload as the successful list. */
  async getFailedInvoicePaymentsList(param: any, signal?: AbortSignal): Promise<any> {
    return this.pagedList('accounts/getFailedInvoicePaymentsList', param, signal);
  }

  private async pagedList(url: string, param: any, signal?: AbortSignal): Promise<any> {
    const d = await this.data<any>(this.api.post(url, param), signal);
    return {
      list: d?.list ?? [], count: d?.count, pageCount: d?.pageCount, startIndex: d?.startIndex, lastIndex: d?.lastIndex,
      hasNext: typeof d?.hasNext === 'boolean' ? d.hasNext : undefined,
    };
  }

  /**
   * The total for the same search / filters (`countOnly`) of the successful list, or of the Failed tab: the API ignores page, limit
   * and sort. Throws when no number comes back, so the list shows "Couldn't count. Retry" rather than 0.
   */
  async getInvoicePaymentCount(params: any, failed: boolean, signal?: AbortSignal): Promise<number> {
    const url = failed ? 'accounts/getFailedInvoicePaymentsList' : 'accounts/getInvoicePaymentsList';
    const res = await this.api.request<any>(this.api.post(url, { ...params, countOnly: true }), signal ? { signal } : undefined);
    const n = Number(typeof res?.data === 'number' ? res.data : res?.data?.count);
    if (!Number.isFinite(n)) throw new Error('countOnly returned no count');
    return n;
  }

  /** Asks the payment gateway (through the backend) what it says about a failed payment; rejects with the server's message. */
  async checkFailedPaymentWithGateway(referenceNumber: string): Promise<any> {
    const res = await this.envelope(this.api.post('accounts/checkFailedPaymentWithGateway', { referenceNumber }));
    if (!res?.success) throw new Error(res?.msg || 'Could not check the payment');
    return res.data;
  }

  /** Full payment record parsed into the model (lines, address, …). */
  async getInvoicePayment(id: string): Promise<InvoicePayment> {
    const payment = new InvoicePayment();
    payment.ParseJson(await this.data(this.api.get('accounts/getInvoicePayment/' + id)));
    return payment;
  }

  saveInvoicePayment(payment: any): Promise<any> {
    return this.envelope(this.api.post('accounts/saveInvoicePayment', payment));
  }

  getInvoicePaymentJournals = (id: string) => this.data(this.api.get('accounts/getInvoicePaymentJournals/' + id));

  DeleteInvPay = (id: any) => this.api.request(this.api.delete('accounts/deleteInvoicePayment/' + id));

  sendInvoicePaymentEmail = (param: any = null) => this.api.request(this.api.post('accounts/sendInvoicePaymentEmail/', param));

  viewInvoicePaymentPdf = (id: any) => this.data(this.api.get('accounts/viewInvoicePaymentPdf/' + id));

  /** Open invoices of a customer (payment form: pick what to settle). */
  customerInvoices = (customerId: any) => this.data<any[]>(this.api.get('accounts/customerInvoices/' + customerId));

  getCustomerBranchReceivable = (customerId: any, branchId: any = '') =>
    this.api.request(this.api.get(`accounts/getCustomerBranchReceivable/${branchId}/${customerId}`));
}
