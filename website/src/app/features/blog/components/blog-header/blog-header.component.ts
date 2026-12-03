import { Component, Input, ChangeDetectionStrategy, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';

import { LanguageSwitcherComponent } from '../language-switcher/language-switcher.component';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { t } from '../../i18n/i18n';

@Component({
  selector: 'app-blog-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, LanguageSwitcherComponent],
  templateUrl: './blog-header.component.html',
  styleUrl: './blog-header.component.css',
})
export class BlogHeaderComponent {
  @Input({ required: true }) lang = 'en';
  @Input() siteName = 'Site';
  @Input() languages: string[] = ['en'];
  @Input() urlFor: ((lang: string) => string | null) | null = null;

  query = '';
  private router = inject(Router);
  private settings = inject(BlogSettingsService);

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settings.blogLink(this.lang, ...segments);

  submit(): void {
    const q = this.query.trim();
    if (!q) return;
    this.router.navigate(this.blogLink('search'), { queryParams: { q } });
  }

  t = (k: string) => t(this.lang, k);
}
