import { inject } from '@angular/core';
import { CanActivateFn, Routes } from '@angular/router';
import { LanguageService } from '@core/i18n/language.service';
import { unsavedChangesGuard } from '@core/guards/unsaved-changes.guard';

/**
 * URL pattern
 *   /settings/plugins                  → grouped catalogue list
 *   /settings/plugins/:slug/:id        → per-plugin configuration form
 *                                        (id = '0' for not-yet-saved)
 *
 * Privilege gate maps to `pluginsSecurity.actions.*` on the settings
 * tile that surfaces this feature.
 */
const translationsLoaded: CanActivateFn = async () => {
  const lang = inject(LanguageService);
  await lang.loadFeature('settings/plugins');
  return true;
};

export const PLUGINS_ROUTES: Routes = [
  {
    path: '',
    data: { pageWidth: 'fluid' },
    canActivate: [translationsLoaded],
    loadComponent: () =>
      import('./pages/list/plugins-list.component').then(m => m.PluginsListComponent),
  },

  // ── WhatsApp ─────────────────────────────────────────────────────────
  {
    path: 'whatsapp-notifications/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/whatsapp-notifications/whatsapp-notifications.component').then(m => m.WhatsappNotificationsComponent),
  },
  {
    path: 'whatsapp-infobip/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/whatsapp-infobip/whatsapp-infobip.component').then(m => m.WhatsappInfobipComponent),
  },
  {
    path: 'whatsapp-wasender/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/whatsapp-wasender/whatsapp-wasender.component').then(m => m.WhatsappWasenderComponent),
  },

  // ── SMS ──────────────────────────────────────────────────────────────
  {
    path: 'sms-infobip/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/sms-infobip/sms-infobip.component').then(m => m.SmsInfobipComponent),
  },
  {
    path: 'sms-bareedsms/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/sms-bareedsms/sms-bareedsms.component').then(m => m.SmsBareedsmsComponent),
  },

  // ── Email ────────────────────────────────────────────────────────────
  {
    path: 'email-smtp/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/email-smtp/email-smtp.component').then(m => m.EmailSmtpComponent),
  },

  // ── Utilities ────────────────────────────────────────────────────────
  {
    path: 'moic/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/moic/moic.component').then(m => m.MoicComponent),
  },
  {
    path: 'footfallcam/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/footfallcam/footfallcam.component').then(m => m.FootfallcamComponent),
  },
  {
    path: 'grub-tech/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/grubtech/grubtech.component').then(m => m.GrubtechComponent),
  },
  {
    path: 'zatca/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    loadComponent: () =>
      import('./pages/forms/zatca/zatca.component').then(m => m.ZatcaComponent),
  },
  {
    path: 'jordanfatoorah/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/jordanfatoorah/jordanfatoorah.component').then(m => m.JordanFatoorahComponent),
  },

  // ── Analytics ────────────────────────────────────────────────────────
  {
    path: 'google-setup',
    data: { pageWidth: 'form' },
    canActivate: [translationsLoaded],
    loadComponent: () =>
      import('./pages/forms/google-setup-guide/google-setup-guide.component').then(m => m.GoogleSetupGuideComponent),
  },
  {
    path: 'google-analytics-ga4/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/google-analytics-ga4/google-analytics-ga4.component').then(m => m.GoogleAnalyticsGa4Component),
  },
  {
    path: 'google-search-console/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/google-search-console/google-search-console.component').then(m => m.GoogleSearchConsoleComponent),
  },

  // ── Marketing Tools ──────────────────────────────────────────────────
  {
    path: 'marketing-setup',
    data: { pageWidth: 'form' },
    canActivate: [translationsLoaded],
    loadComponent: () =>
      import('./pages/forms/marketing-setup-guide/marketing-setup-guide.component').then(m => m.MarketingSetupGuideComponent),
  },
  {
    path: 'google-tag/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/google-tag/google-tag.component').then(m => m.GoogleTagComponent),
  },
  {
    path: 'facebook-pixel/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/facebook-pixel/facebook-pixel.component').then(m => m.FacebookPixelComponent),
  },

  // ── AI ───────────────────────────────────────────────────────────────
  {
    path: 'content-ai/:id',
    data: { pageWidth: 'narrow' },
    canActivate: [translationsLoaded],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./pages/forms/content-ai/content-ai.component').then(m => m.ContentAiComponent),
  },
];
