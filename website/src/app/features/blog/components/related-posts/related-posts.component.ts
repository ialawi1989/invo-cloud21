import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';

import { PostSummary } from '../../models/blog.types';
import { PublicBlogDisplaySettings } from '../../models/blog-settings.types';
import { PostCardComponent } from '../post-card/post-card.component';
import { t } from '../../i18n/i18n';

@Component({
  selector: 'app-related-posts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PostCardComponent],
  templateUrl: './related-posts.component.html',
  styleUrl: './related-posts.component.css',
})
export class RelatedPostsComponent {
  @Input() posts: PostSummary[] | null = null;
  @Input({ required: true }) lang = 'en';
  @Input({ required: true }) display!: PublicBlogDisplaySettings;
  t = t;
}
