import {
  Component, OnInit, ViewChild, inject, signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { ToastService } from '@shared/components/toast/services/toast.service';
import { MODAL_REF } from '../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../shared/modal/services/modal.service';
import { withTranslations } from '../../i18n/with-translations';

import { AiService } from '../services/ai.service';
import { AiSettings } from '../models/ai.types';
import { AiSettingsFormComponent } from '../ai-settings-form/ai-settings-form.component';

/**
 * Per-employee Content AI override (profile drawer → "AI Override").
 *
 * Same fields as the company-level Plugins form, but POSTs to
 * `ai/settings/employee`. "Use company default" clears the personal
 * override (`ai/settings/employee/clear`) so the company-wide Content
 * AI plugin applies again. The personal key overrides the company one.
 */
@Component({
  selector: 'app-employee-ai-override',
  standalone: true,
  imports: [CommonModule, TranslateModule, AiSettingsFormComponent],
  styleUrls: ['../../../features/settings/plugins/pages/forms/plugin-fields.scss', './employee-ai-override.component.local.scss'],
  templateUrl: './employee-ai-override.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class EmployeeAiOverrideComponent implements OnInit {
  private ai    = inject(AiService);
  private toast = inject(ToastService);
  readonly ref  = inject<ModalRef>(MODAL_REF);

  @ViewChild('form') form?: AiSettingsFormComponent;

  settings = signal<AiSettings | null>(null);
  saving   = signal(false);
  dirty    = signal(false);

  constructor() { withTranslations('settings/plugins'); }

  async ngOnInit(): Promise<void> {
    this.settings.set(await this.ai.getEmployeeSettings());
  }

  async save(): Promise<void> {
    const payload = this.form?.buildPayload();
    if (!payload) return;
    this.saving.set(true);
    try {
      const next = await this.ai.saveEmployeeSettings(payload);
      this.settings.set(next);
      this.form?.reset(next);
      this.dirty.set(false);
      this.toast.success('PLUGINS.AI.SAVED');
      this.ref.close(true);
    } catch (err: any) {
      this.toast.error(err?.message || 'PLUGINS.COMMON.SAVE_FAILED');
    } finally {
      this.saving.set(false);
    }
  }

  async useCompanyDefault(): Promise<void> {
    this.saving.set(true);
    try {
      await this.ai.clearEmployeeSettings();
      const next = await this.ai.getEmployeeSettings();
      this.settings.set(next);
      this.form?.reset(next);
      this.toast.success('PLUGINS.AI.CLEARED');
    } finally {
      this.saving.set(false);
    }
  }
}
