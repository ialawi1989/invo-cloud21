import {
  AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostBinding, computed, contentChild, inject, input,
  signal, viewChild,
} from '@angular/core';
import { SettingsModeService } from '../../../core/layout/services/settings-mode.service';
import { BreadcrumbsComponent } from '../breadcrumbs/breadcrumbs.component';
import type { BreadcrumbItem } from '../breadcrumbs/models/breadcrumbs.types';
import { FormActionsComponent } from '../form-actions/form-actions.component';

/** Height of the fixed top bar the slim sticky bar sits under. */
const TOPBAR_PX = 56;

/**
 * The one page header of the app: breadcrumb, title, description, an optional count, and an actions slot.
 *
 * Fixed rhythm, the same on every page (no page overrides it):
 *   breadcrumb · 8px · title row (22px / 28px, weight 600) · 4px · description (14px / 20px, muted) · 20px · content
 *
 * - `trail` is the full trail a page already builds, ending with the page itself. The header shows only the PARENTS: the
 *   last crumb is dropped because the title is shown right below it. In settings mode `<app-breadcrumbs>` rewrites the
 *   trail to "Settings › Group".
 * - The one `<h1>` of the page lives here.
 * - Slots: `[pageLead]` (before the title — a logo), `[pageDescriptionExtra]` (inline after the description — a docs link),
 *   `[pageCount]` (inline after the title — a count pill, a status chip) and `[pageActions]` (end of the title row,
 *   top-aligned with it: primary actions, KPI cards, a Cards/Table toggle). Table toolbar controls stay in the table.
 * - A form page projects `<app-form-actions pageActions>` into the actions slot. When that header scrolls out of view the
 *   same actions turn into a slim bar directly under the top bar (title at the start, actions at the end), so Save never
 *   scrolls away. It is the same DOM, switched with CSS positioning: no layout shift, no duplicate buttons, same focus order.
 *
 * The header does not set any outer padding, margin or width: the shell's page frame owns those.
 */
@Component({
  host: { '[style.--ph-topbar.px]': 'topbarPx' },
  selector: 'app-page-header',
  standalone: true,
  imports: [BreadcrumbsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './page-header.component.html',
  styleUrl: './page-header.component.scss'
})
export class PageHeaderComponent implements AfterViewInit {
  readonly topbarPx = TOPBAR_PX;
  /** The page title (required). Rendered as the page's only <h1>. */
  readonly title = input.required<string>();
  readonly description = input<string | null>(null);
  /** A plain count shown as a badge after the title. For anything richer (a button, a skeleton) project `[pageCount]`. */
  readonly count = input<number | string | null>(null);
  /** The page's full trail, ending with the page itself; only the parents are shown. */
  readonly trail = input<BreadcrumbItem[]>([]);

  private readonly settings = inject(SettingsModeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly root = viewChild<ElementRef<HTMLElement>>('root');

  /** Present when this is a form page: only those headers turn their actions into the slim sticky bar. */
  private readonly formActions = contentChild(FormActionsComponent);
  /** Set when the form actions are projected through another component (a list page, a save bar), where they cannot be detected. */
  readonly stickyActions = input(false);
  /** Actions row only — for a page whose title and breadcrumb are already shown by a parent shell (the employee record). */
  readonly bare = input(false);
  @HostBinding('class.ph--bare') get isBare(): boolean { return this.bare(); }
  @HostBinding('class.ph--has-form-actions') get hasFormActions(): boolean { return !!this.formActions() || this.stickyActions(); }

  protected readonly stuck = signal(false);
  @HostBinding('class.ph--stuck') get isStuck(): boolean { return this.stuck() && this.hasFormActions; }

  protected readonly parents = computed<BreadcrumbItem[]>(() => {
    const t = this.trail();
    return t.length > 1 ? t.slice(0, -1) : [];
  });

  /** Parents to show, or — in the settings shell — the Settings › Group crumb even when a page has no parents of its own. */
  protected readonly showCrumbs = computed(() => this.parents().length > 0 || this.settings.crumbsInShell());

  ngAfterViewInit(): void {
    const el = this.root()?.nativeElement;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    // Stuck = the header's bottom edge has gone above the top bar. The margin makes "under the top bar" count as out of view.
    const io = new IntersectionObserver(([e]) => {
      const above = !e.isIntersecting && e.boundingClientRect.bottom < TOPBAR_PX + 1;
      if (above !== this.stuck()) { if (above) this.measure(); this.stuck.set(above); }
    }, { rootMargin: `-${TOPBAR_PX}px 0px 0px 0px`, threshold: [0, 1] });
    io.observe(el);
    // Keep the bar aligned with the content when the window or the frame resizes (sidebar collapse, rail toggle, rotation).
    const frame = this.host.nativeElement.closest('.page-frame');
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (this.stuck()) this.measure(); }) : null;
    ro?.observe(this.host.nativeElement); if (frame) ro?.observe(frame);
    const onResize = () => { if (this.stuck()) this.measure(); };
    window.addEventListener('resize', onResize);
    this.destroyRef.onDestroy(() => { io.disconnect(); ro?.disconnect(); window.removeEventListener('resize', onResize); });
  }

  /** Physical positions for the fixed bar and actions, from where the content really is (rail, sidebar, RTL all included). */
  private measure(): void {
    const host = this.host.nativeElement;
    const frame = host.closest('.page-frame') as HTMLElement | null;
    if (!frame) return;
    const h = host.getBoundingClientRect(), f = frame.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    const s = host.style;
    s.setProperty('--ph-bar-left', f.left + 'px');
    s.setProperty('--ph-bar-width', f.width + 'px');
    s.setProperty('--ph-pad-left', Math.max(0, h.left - f.left) + 'px');
    s.setProperty('--ph-pad-right', Math.max(0, f.right - h.right) + 'px');
    s.setProperty('--ph-act-left', rtl ? h.left + 'px' : 'auto');
    s.setProperty('--ph-act-right', rtl ? 'auto' : Math.max(0, vw - h.right) + 'px');
  }
}
