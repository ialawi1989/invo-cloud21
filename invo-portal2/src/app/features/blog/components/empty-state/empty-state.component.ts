import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * Centered illustration + title + description + optional action(s).
 *
 * Used across the blog pages for:
 *   - "No posts yet" first-run empty state
 *   - "No comments match your filters" filtered empty
 *   - "Couldn't load …" error retry state
 *
 * Tone (`info` / `error`) controls the illustration colour palette so the
 * same component covers "happy empty" and "failed to load" without each
 * caller having to swap classes.
 */
@Component({
  selector: 'app-blog-empty-state',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './empty-state.component.html',
  styleUrl: './empty-state.component.scss',
})
export class EmptyStateComponent {
  /** Pre-baked SVG illustration. Pick the one that matches the page. */
  icon = input<'posts' | 'comments' | 'tags' | 'error' | 'search' | 'default'>('default');

  /** Visual tone — controls the illustration tint. */
  tone = input<'info' | 'error' | 'warn'>('info');

  title       = input.required<string>();
  description = input<string>('');

  primaryLabel   = input<string>('');
  secondaryLabel = input<string>('');

  primary   = output<void>();
  secondary = output<void>();
}
