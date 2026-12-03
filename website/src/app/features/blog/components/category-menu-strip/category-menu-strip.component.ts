import { Component, Input, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { BlogTaxonomy } from '../../models/blog.types';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { t } from '../../i18n/i18n';

@Component({
  selector: 'app-category-menu-strip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink, RouterLinkActive],
  templateUrl: './category-menu-strip.component.html',
  styleUrl: './category-menu-strip.component.css',
})
export class CategoryMenuStripComponent {
  private settings = inject(BlogSettingsService);
  @Input({ required: true }) lang = 'en';
  @Input({ required: true }) categories: BlogTaxonomy[] = [];

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settings.blogLink(this.lang, ...segments);

  t = (k: string) => t(this.lang, k);
}
