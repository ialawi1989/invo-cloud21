import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { ToastService } from '@shared/components/toast/services/toast.service';

import { ORIGINAL_LANG, TranslationsStore } from '../../services/translations.store';
import { MultilingualSettingsService } from '../../services/multilingual-settings.service';
import { MultilingualSettings, UrlStructure } from '../../services/multilingual-settings.types';

interface UrlOption { value: UrlStructure; example: string; }

/**
 * Multilingual → General Settings (Wix parity). Three cards:
 *   1. Language auto-switch (toggle, auto-saved; SEO warning when on)
 *   2. Default visitor language (radio list, Edit/Cancel/Save)
 *   3. URL structure (radio list, Edit/Cancel/Save)
 *
 * Renders inside the Translation Manager full-page shell, so it inherits the
 * Exit-to-Settings top bar.
 */
@Component({
  selector: 'app-multilingual-general-settings',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './multilingual-general-settings.component.html',
  styleUrl: './multilingual-general-settings.component.scss',
})
export class MultilingualGeneralSettingsComponent implements OnInit {
  protected store = inject(TranslationsStore);
  private settingsSvc = inject(MultilingualSettingsService);
  private toast = inject(ToastService);

  loading = signal(true);
  saving = signal(false);

  autoSwitch = signal(false);
  defaultLanguage = signal(ORIGINAL_LANG);
  urlStructure = signal<UrlStructure>('subdirectory');
  /** Codes rendered right-to-left (drives per-language direction). */
  rtlLanguages = signal<string[]>([]);
  /** The site's supported languages (single source of truth). */
  supported = signal<string[]>([]);

  editing = signal<null | 'lang' | 'url'>(null);
  draftLang = signal(ORIGINAL_LANG);
  draftUrl = signal<UrlStructure>('subdirectory');

  /** The site's languages (original first, then the rest) — from the single
   *  `supported` source of truth. */
  siteLanguages = computed(() => {
    const rest = this.supported().filter(c => c !== ORIGINAL_LANG);
    return [ORIGINAL_LANG, ...rest].map(c => ({ code: c, label: this.label(c), original: c === ORIGINAL_LANG }));
  });

  // Subdomain (en.mysite.com) is infra-level (host parsing collides with the
  // tenant slug) — hidden until the server side supports it.
  readonly urlOptions: UrlOption[] = [
    { value: 'subdirectory', example: 'mysite.com/en' },
    { value: 'parameter',    example: 'mysite.com/?lang=en' },
  ];

  constructor() { withTranslations('settings/translations'); }

  async ngOnInit(): Promise<void> {
    try {
      const s = await this.settingsSvc.get();
      this.autoSwitch.set(s.autoSwitch);
      this.defaultLanguage.set(s.defaultLanguage);
      this.urlStructure.set(s.urlStructure);
      this.rtlLanguages.set([...s.rtlLanguages]);
      this.supported.set([...s.supported]);
    } finally {
      this.loading.set(false);
    }
  }

  isRtl(code: string): boolean {
    return this.rtlLanguages().includes(code);
  }

  async setDir(code: string, dir: 'ltr' | 'rtl'): Promise<void> {
    const set = new Set(this.rtlLanguages());
    if (dir === 'rtl') set.add(code); else set.delete(code);
    this.rtlLanguages.set([...set]);
    await this.persist();
  }

  urlExample(value: UrlStructure): string {
    return this.urlOptions.find(o => o.value === value)?.example ?? '';
  }

  /** Display label for a language code (the source language isn't in the
   *  catalogue, so special-case it). */
  label(code: string): string {
    return code === ORIGINAL_LANG ? 'English' : this.store.langLabel(code);
  }

  toggleEdit(which: 'lang' | 'url'): void {
    if (this.editing() === which) { this.editing.set(null); return; }
    if (which === 'lang') this.draftLang.set(this.defaultLanguage());
    else this.draftUrl.set(this.urlStructure());
    this.editing.set(which);
  }
  cancelEdit(): void { this.editing.set(null); }

  async toggleAutoSwitch(): Promise<void> {
    this.autoSwitch.set(!this.autoSwitch());
    await this.persist();
  }

  async saveLang(): Promise<void> {
    this.defaultLanguage.set(this.draftLang());
    this.editing.set(null);
    await this.persist();
  }

  async saveUrl(): Promise<void> {
    this.urlStructure.set(this.draftUrl());
    this.editing.set(null);
    await this.persist();
  }

  private async persist(): Promise<void> {
    this.saving.set(true);
    const payload: MultilingualSettings = {
      autoSwitch: this.autoSwitch(),
      defaultLanguage: this.defaultLanguage(),
      urlStructure: this.urlStructure(),
      rtlLanguages: this.rtlLanguages(),
      supported: this.supported(),
    };
    try {
      await this.settingsSvc.save(payload);
      this.toast.success('TRANSLATIONS.GENERAL.SAVED');
    } catch (e: any) {
      this.toast.error('TRANSLATIONS.GENERAL.SAVE_FAILED', e?.message);
    } finally {
      this.saving.set(false);
    }
  }
}
