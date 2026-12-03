import { Component, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { DiscountFieldComponent, DiscountValue } from '@shared/components/discount-field/discount-field.component';

import { Invoice } from '../../models/invoice.model';
import { DocumentLineEditor } from '../../services/document-line-editor';

/** Customer notes + totals block below the lines of a sales document (Invoice / Estimate / …) (sub total, discount, tax, charge, delivery, total). */
@Component({
  selector: 'app-doc-totals',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, MycurrencyPipe, SearchDropdownComponent, DiscountFieldComponent],
  templateUrl: './doc-totals.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './doc-totals.component.scss',
})
export class DocTotalsComponent {
  doc = input.required<Invoice>();
  /** Sales documents (invoice / credit note): on an inclusive-tax document show the sub total and discount with their tax in them, labelled "(inc)". */
  inclusiveDisplay = input(false);
  inc = () => this.inclusiveDisplay() && this.doc().isInclusiveTax;
  /** i18n key of the hint under the notes box (names the document). */
  notesHintKey = input<string>('DOC_FORM.NOTES_HINT');
  editor = input.required<DocumentLineEditor>();
  surcharges = input<any[]>([]);
  /** Discount / charge / delivery are shown, not edited (credit notes take them from the invoice). */
  readonlyTotals = input<boolean>(false);
  /** Purchase orders: no notes box, discount, charge or delivery - just sub total, tax, rounding and total. */
  simple = input<boolean>(false);
  changed = output<void>();

  byId = (a: any, b: any) => a?.id === b?.id;
  chargeLabel = (c: any) => c?.name ?? '';
  chargeOf = () => this.surcharges().find(s => s.id == this.doc().chargeId) ?? null;

  onNote(v: string): void { this.doc().note = v; this.changed.emit(); }
  onDiscount(d: DiscountValue): void { this.editor().setInvoiceDiscount(d); this.changed.emit(); }
  onCharge(id: string | null): void { this.editor().setCharge(this.surcharges().find(s => s.id == id)); this.changed.emit(); }
  onDelivery(v: any): void {
    this.doc().deliveryCharge = Number(v) || 0;
    this.doc().calculateTotal();
    this.changed.emit();
  }
}
