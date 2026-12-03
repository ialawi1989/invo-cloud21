import {
  Component, OnInit, ViewChild, computed, inject, signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ToastService } from '@shared/components/toast/services/toast.service';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import type { CanLeaveComponent } from '@core/guards/unsaved-changes.guard';
import { AiService } from '@core/ai/services/ai.service';
import { AiSettings } from '@core/ai/models/ai.types';
import { AiSettingsFormComponent } from '@core/ai/ai-settings-form/ai-settings-form.component';
import { AiUsageCardComponent } from '@core/ai/ai-usage-card/ai-usage-card.component';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';

/**
 * Content AI — company-level configuration. Lives in the Plugins page
 * (NOT a standalone settings page): the backend stores it in the same
 * Plugins table (pluginName='ContentAI', type='AI'), so semantically it
 * is a plugin. POSTs to `ai/settings/company`.
 */
@Component({
  selector: 'app-plugin-content-ai',
  standalone: true,
  imports: [
    CommonModule, TranslateModule,
    PluginFormShellComponent, AiSettingsFormComponent, AiUsageCardComponent,
  ],
  templateUrl: './content-ai.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['../plugin-fields.scss'],
})
export class ContentAiComponent implements OnInit, CanLeaveComponent {
  private ai        = inject(AiService);
  private toast     = inject(ToastService);
  private router    = inject(Router);
  private translate = inject(TranslateService);

  @ViewChild('form') form?: AiSettingsFormComponent;
  @ViewChild(AiUsageCardComponent) usageCard?: AiUsageCardComponent;

  loading    = signal(false);
  saving     = signal(false);
  dirty      = signal(false);
  testing    = signal(false);
  testResult = signal<{ ok: boolean; message?: string } | null>(null);
  settings   = signal<AiSettings | null>(null);

  breadcrumbs = computed<BreadcrumbItem[]>(() => [
    { label: this.translate.instant('SETTINGS.TITLE'), routerLink: '/settings' },
    { label: this.translate.instant('PLUGINS.LIST.TITLE'), routerLink: '/settings/plugins' },
    { label: this.translate.instant('PLUGINS.AI.TITLE') },
  ]);

  async ngOnInit(): Promise<void> {
    this.loading.set(true);
    try {
      this.settings.set(await this.ai.getCompanySettings());
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    const payload = this.form?.buildPayload();
    if (!payload) return;
    this.saving.set(true);
    try {
      const next = await this.ai.saveCompanySettings(payload);
      this.settings.set(next);
      this.form?.reset(next);
      this.dirty.set(false);
      this.toast.success('PLUGINS.AI.SAVED');
      this.back();
    } catch (err: any) {
      this.toast.error(err?.message || 'PLUGINS.COMMON.SAVE_FAILED');
    } finally {
      this.saving.set(false);
    }
  }

  /** Verify the saved configuration with a tiny throwaway generation. */
  async test(): Promise<void> {
    this.testing.set(true);
    this.testResult.set(null);
    let got = '';
    try {
      await this.ai.generateStream(
        { task: 'custom', prompt: 'Reply with the single word: OK', stream: true },
        (t) => { got += t; },
      );
      this.testResult.set(
        got.trim().length > 0
          ? { ok: true }
          : { ok: false, message: this.translate.instant('PLUGINS.COMMON.TEST_FAILED') },
      );
    } catch (e: any) {
      this.testResult.set({ ok: false, message: e?.message });
    } finally {
      this.testing.set(false);
      void this.usageCard?.refresh(); // the test is a recorded call
    }
  }

  back(): void { void this.router.navigate(['/settings/plugins']); }
  hasUnsavedChanges(): boolean { return this.dirty(); }
}
