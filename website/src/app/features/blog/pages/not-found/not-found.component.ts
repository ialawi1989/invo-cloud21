import { Component, ChangeDetectionStrategy, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { t } from '../../i18n/i18n';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterLink],
  templateUrl: './not-found.component.html',
  styleUrl: './not-found.component.css',
})
export class NotFoundPage implements OnInit {
  private route = inject(ActivatedRoute);
  private settings = inject(BlogSettingsService);
  lang = signal('en');
  t = t;

  /** Blog router commands, lang-less for the default language. */
  blogLink = (...segments: (string | number)[]) => this.settings.blogLink(this.lang(), ...segments);

  ngOnInit(): void {
    const s = this.route.snapshot;
    this.lang.set(s.paramMap.get('lang') || s.queryParamMap.get('lang') || 'en');
  }
}
