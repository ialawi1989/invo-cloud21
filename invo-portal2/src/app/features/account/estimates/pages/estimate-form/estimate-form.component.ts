import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import type { DropdownMenuBtnItem } from '@shared/components/dropdown-menu-btn/dropdown-menu-btn.component';
import { SearchDropdownComponent } from '@shared/components/dropdown';
import { DatePickerComponent } from '@shared/components/datepicker/date-picker.component';
import { EntityCustomFieldsComponent } from '../../../../../shared/components/entity-custom-fields/entity-custom-fields.component';

import { Estimate } from '../../../models/estimate.model';
import { Invoice } from '../../../models/invoice.model';
import { EstimateActions } from '../../services/estimate-actions';
import { EstimatesService } from '../../services/estimates.service';
import { ESTIMATE_RULES } from '../../services/estimate-validation';
import { DocFormConfig, DocFormService, DocumentFormBase, ymd } from '../../../services/document-form-base';
import { salesLinesConfig } from '../../../services/sales-lines.config';
import { DocLinesConfig } from '../../../components/doc-lines-table/models/doc-lines.types';
import { DocLinesTableComponent } from '../../../components/doc-lines-table/doc-lines-table.component';
import { DocAttachmentsCardComponent } from '../../../components/doc-attachments-card/doc-attachments-card.component';
import { DocFormShellComponent } from '../../../../../shared/components/doc-form-shell/doc-form-shell.component';
import { DocPartySectionComponent } from '../../../components/doc-party-section/doc-party-section.component';
import { DocTotalsComponent } from '../../../components/doc-totals/doc-totals.component';

import { TooltipDirective } from '@shared/directives/tooltip.directive';
/**
 * Estimates → create / edit / clone page (`/account/estimate/:id`, `0` = new, `?cloned=yes`).
 * Built on the shared document-form base: what is specific here is the expiry date and the
 * absence of statuses (no draft, no void — saved lines are deleted instead).
 */
@Component({
  selector: 'app-estimate-form',
  standalone: true,
  imports: [TooltipDirective, 
    CommonModule, FormsModule, ReactiveFormsModule, RouterLink, TranslateModule,
    DocFormShellComponent, DocPartySectionComponent, SearchDropdownComponent, DatePickerComponent,
    DocLinesTableComponent, DocAttachmentsCardComponent, DocTotalsComponent, EntityCustomFieldsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './estimate-form.component.html',
})
export class EstimateFormComponent extends DocumentFormBase {
  private estimates = inject(EstimatesService);

  readonly cfg: DocFormConfig = {
    features: ['account/estimates'],
    routeBase: '/account/estimate',
    viewRoute: '/account/estimate/view',
    numberField: 'estimateNumber',
    dateField: 'estimateDate',
    numberModule: 'estimate',
    numberNameKey: 'ESTIMATES.FORM.ESTIMATE',
    numberModeKey: 'invo_estimate_number_mode',
    rules: ESTIMATE_RULES,
    privilegeRoot: 'estimateSecurity',
    whatsappType: 'estimate',
    pdfName: 'estimate.pdf',
    titleKey: 'ESTIMATES.FORM.ESTIMATE',
    newCrumbKey: 'ESTIMATES.FORM.NEW_ESTIMATE',
    editCrumbKey: 'ESTIMATES.FORM.EDIT_ESTIMATE',
    listCrumbKey: 'ESTIMATES.LIST.ESTIMATES_LIST',
    dashboardCrumbKey: 'ESTIMATES.DASHBOARD',
    hasStatus: false,
    primaryKind: 'list',
    menuKinds: ['send'],
  };

  protected svc: DocFormService = {
    get: id => this.estimates.getEstimate(id),
    getNumber: () => this.estimates.getEstimateNumber(),
    save: d => this.estimates.saveEstimate(d),
    pdf: id => this.estimates.viewEstimatePdf(id),
    sendEmail: (payload, id) => this.estimates.sendEstimateEmail({ ...payload, estimateId: id }),
  };

  protected actions = inject(EstimateActions);

  convertToInvoice(): void { this.actions.goConvert(this.est.id!); }

  /** "Actions" dropdown of a saved estimate — items and behaviour come from the shared {@link EstimateActions}. */
  actionsMenu(): DropdownMenuBtnItem[] {
    const d = this.est;
    if (this.formStatus !== 'edit' || !d?.id) return [];
    return this.actions.menu(d, d.id, () => { this.dirty = false; this.form.markAsPristine(); this.afterSaveRoute(); });
  }

  protected newDoc(): Estimate { return new Estimate(); }
  protected makeLinesConfig(): DocLinesConfig {
    return {
      taxType: 'editable',
      ...salesLinesConfig(() => this.doc!, this.lookups, {
        canAdjustPrice: () => this.actions.canAdjustPrice,
        barcodeType: 'estimate',
        subItems: true,
        canRemove: line => (line as any).source !== 'POS' && this.doc?.source !== 'POS',
      }),
    };
  }

  get est(): Estimate { return this.doc as Estimate; }

  protected override afterInit(): void {
    this.editor!.deleteMode = true;
    if (this.formStatus === 'clone') {
      const d = new Date();
      d.setMonth(d.getMonth() + 1);
      this.est.estimateExpDate = ymd(d);
    }
  }

  protected override prepareLoaded(d: Invoice): void {
    const e = d as Estimate;
    if (!e.estimateExpDate) e.estimateExpDate = e.estimateDate;
  }

  // ── dates ──────────────────────────────────────────────────────────
  get estimateDate(): Date { return this.cachedDate(this.est.estimateDate); }
  get expiryDate(): Date { return this.cachedDate(this.est.estimateExpDate); }
  get expiryBeforeDate(): boolean { return ymd(this.expiryDate) < ymd(this.estimateDate); }

  onEstimateDate(v: any): void {
    if (!(v instanceof Date)) return;
    this.est.estimateDate = v;
    if (ymd(v) > String(this.est.estimateExpDate).slice(0, 10)) this.est.estimateExpDate = ymd(v);
    this.markDirty();
  }

  onExpiryDate(v: any): void {
    if (!(v instanceof Date)) return;
    this.est.estimateExpDate = ymd(v);
    this.markDirty();
  }

  protected override blockSave(): string | null {
    // Legacy: a negative total (a discount larger than the lines) can't be saved.
    if (this.est.total < 0) return this.lang.instant('ESTIMATES.FORM.TOTAL_IS_MINUS');
    return this.expiryBeforeDate ? this.lang.instant('ESTIMATES.FORM.EXPIRY_BEFORE_DATE') : null;
  }
}
