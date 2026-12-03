import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { PluginFormShellComponent } from '../../../components/plugin-form-shell/plugin-form-shell.component';
import { PluginFormBase } from '../utils/plugin-form.base';

const URL_RE = /^https?:\/\/[^\s]+$/i;
const DEFAULT_BASE_URL = 'https://wasenderapi.com';

/** WhatsApp via WaSender — token (secret) + optional base URL. No
 *  template-approval flow, so no templates panel. */
@Component({
  selector: 'app-plugin-whatsapp-wasender',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, PluginFormShellComponent],
  styleUrls: ['../plugin-fields.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './whatsapp-wasender.component.html',
})
export class WhatsappWasenderComponent extends PluginFormBase implements OnInit {
  protected pluginName = 'Whatsapp WaSender';
  protected titleKey = 'PLUGINS.WHATSAPP.WASENDER_TITLE';

  errBaseUrl = false;

  ngOnInit(): void { void this.init(['wasender_token']); }

  onChange(): void { this.markDirty(); if (this.submitted()) this.validate(); }

  private validate(): boolean {
    const url = (this.plugin.settings.wasender_baseUrl ?? '').trim();
    this.errBaseUrl = !!url && !URL_RE.test(url);
    return !this.errBaseUrl;
  }

  save(): void {
    this.submitted.set(true);
    if (!this.validate()) return;
    const s = this.plugin.settings;
    const settings: Record<string, unknown> = {
      enable: !!s.enable,
      wasender_baseUrl: (s.wasender_baseUrl ?? '').trim() || DEFAULT_BASE_URL,
    };
    if (this.shouldSendSecret('wasender_token')) settings['wasender_token'] = (s.wasender_token ?? '').trim();
    void this.persist({ ...this.basePayload(), settings });
  }
}
