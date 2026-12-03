import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { PageHeaderComponent } from '../page-header/page-header.component';
import type { BreadcrumbItem } from '@shared/components/breadcrumbs/models/breadcrumbs.types';
import { ListSearchComponent } from '@shared/components/list-search/list-search.component';

/**
 * Shared chrome for list / index pages.
 *
 * Wraps three pieces every settings list page repeats by hand:
 *
 *   1. Page header — breadcrumbs + title + subtitle, with an optional
 *      action button on the trailing edge (e.g. "+ Add new"). Project
 *      action buttons via `[shellActions]`.
 *
 *   2. Toolbar — `<app-list-search>` paired with a prev/next pager.
 *      Both are driven by inputs/outputs so the parent owns the
 *      actual state. Optional extras (filter chips, type tabs) can be
 *      projected via `[shellToolbarExtra]`.
 *
 *   3. Card — wraps the table in a rounded panel that owns the empty
 *      and loading states. The parent projects the actual `<table>`
 *      (or any other body markup) as default content. Empty-state
 *      customisation goes through `[shellEmpty]` so each page can keep
 *      its own icon + message + call-to-action.
 *
 * **What this component DOES NOT do**:
 *   - Own the row templates. Rows differ too much across pages (drag
 *     handles, custom badges, multi-row groups). Pages keep their own
 *     table markup.
 *   - Own the search state. Parent owns the signal; we just wire it
 *     into the shared `<app-list-search>` with the same submit-on-
 *     enter UX every list page uses.
 *
 * Restyle the whole settings-style list surface by editing this file.
 */
@Component({
  selector: 'app-list-shell',
  standalone: true,
  imports: [
    CommonModule,
    TranslateModule,
    PageHeaderComponent,
    ListSearchComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './list-shell.component.html',
  styleUrl: './list-shell.component.scss',
})
export class ListShellComponent {
  // ── Header ─────────────────────────────────────────────────────────
  @Input() title = '';
  @Input() subtitle = '';
  @Input() breadcrumbs: BreadcrumbItem[] | null = null;
  /** Drop the 1100px max-width so the shell stretches edge-to-edge.
   *  Set on pages where the existing layout was already full-width. */
  @Input() wide = false;

  // ── Search ─────────────────────────────────────────────────────────
  @Input() search = '';
  @Input() searchPlaceholder = '';
  /** Emit `search` on every keystroke (for client-side filters)
   *  instead of waiting for Enter / submit. */
  @Input() searchLive = false;
  @Output() searchChange = new EventEmitter<string>();
  @Output() searchClear  = new EventEmitter<void>();

  // ── Pagination ─────────────────────────────────────────────────────
  @Input() page = 1;
  @Input() pageCount = 1;
  @Input() total = 0;
  /** Pre-formatted "1–15 of 42" string — owned by the parent so it
   *  can use whatever pluralisation rules the page already has. */
  @Input() rangeLabel = '';
  @Output() prevPage = new EventEmitter<void>();
  @Output() nextPage = new EventEmitter<void>();

  // ── State ──────────────────────────────────────────────────────────
  @Input() loading = false;
  /** True when there are no rows to show. Controls whether the empty
   *  slot or the projected body content renders. */
  @Input() hasRows = false;
  /** True when the page projects its own loading content into
   *  `[shellLoading]` (e.g. a skeleton table). The default spinner
   *  is suppressed in that case. */
  @Input() customLoading = false;

  // ── Layout knobs ───────────────────────────────────────────────────
  /** Hide the toolbar entirely on pages that need a custom header
   *  layout. Defaults to false. */
  @Input() hideToolbar = false;
  /** Drop the card's internal padding when the slotted content
   *  already manages its own spacing (e.g. a `<table>`). */
  @Input() cardFlush = false;
  /** Skip the rounded card wrapper entirely — for pages that render
   *  a grid of cards or any other surface that owns its own framing
   *  (e.g. the custom-fields page). Loading + empty states still
   *  render, but without the rounded panel around them. */
  @Input() hideCard = false;
}
