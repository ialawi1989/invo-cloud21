import { Component, Input, ChangeDetectionStrategy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { inject } from '@angular/core';

import { nativeLanguageName } from '../../i18n/i18n';
import { BlogSettingsService } from '../../services/blog-settings.service';

/**
 * Language switcher used in the blog header and on the post page.
 *
 * Two ways to override the target URL:
 *   - `urlFor(lang)` callback — for post pages, returns the hreflang
 *     alternate URL.
 *   - default — replaces the first segment of the current URL with
 *     the new lang code. Works for /:lang/blog, /:lang/blog/category/:slug,
 *     /:lang/blog/authors/:slug, etc.
 */
@Component({
  selector: 'app-language-switcher',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  templateUrl: './language-switcher.component.html',
  styleUrl: './language-switcher.component.css',
})
export class LanguageSwitcherComponent {
  @Input({ required: true }) languages: string[] = [];
  @Input({ required: true }) current = 'en';
  /** Custom resolver so post pages can navigate to the translated slug. */
  @Input() urlFor: ((lang: string) => string | null) | null = null;

  private router = inject(Router);
  private settingsSvc = inject(BlogSettingsService);
  open = signal(false);

  name(code: string): string { return nativeLanguageName(code); }

  pick(lang: string): void {
    this.open.set(false);
    if (lang === this.current) return;

    const s = this.settingsSvc.settings();
    const supported = s.languages.supported;

    // Custom resolver wins (e.g. the post page's translated-slug URL). It
    // returns a subdirectory-shaped path (/xx/blog/slug).
    let resolved: string | null = null;
    if (this.urlFor) resolved = this.urlFor(lang);

    if (s.languages.urlStructure === 'parameter') {
      // Parameter mode: lang-less path + `?lang=`. Default language → clean URL
      // (no param); a non-default language adds `?lang=xx`.
      const [rawPath, rawQuery] = (resolved ?? this.router.url).split('?');
      const segs = rawPath.split('/').filter(Boolean);
      if (segs.length && supported.includes(segs[0])) segs.shift(); // drop any lang segment
      const params = new URLSearchParams(rawQuery ?? '');
      if (lang === s.languages.default) params.delete('lang');
      else params.set('lang', lang);
      const q = params.toString();
      this.router.navigateByUrl('/' + segs.join('/') + (q ? '?' + q : ''));
      return;
    }

    // Subdirectory mode. The DEFAULT language is served lang-less (/blog/...);
    // every other language carries a /:lang prefix (/ar/blog/...).
    if (resolved) { this.router.navigateByUrl(resolved); return; }
    const [path, query] = this.router.url.split('?');
    const segments = path.split('/').filter(Boolean);
    // Drop a leading language segment if present, leaving the lang-less path
    // (e.g. ['blog','category','x']); default-language URLs are already so.
    if (segments.length && supported.includes(segments[0])) segments.shift();
    const parts = lang === s.languages.default ? segments : [lang, ...segments];
    this.router.navigateByUrl('/' + parts.join('/') + (query ? '?' + query : ''));
  }
}
