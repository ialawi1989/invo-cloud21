import { Component, Input, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

import { PostAuthorRef } from '../../models/blog.types';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { t } from '../../i18n/i18n';

@Component({
  selector: 'app-author-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink],
  templateUrl: './author-card.component.html',
  styleUrl: './author-card.component.css',
})
export class AuthorCardComponent {
  private settings = inject(BlogSettingsService);
  @Input() author: PostAuthorRef | null = null;
  @Input({ required: true }) lang = 'en';
  t = t;

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settings.blogLink(this.lang, ...segments);
}
