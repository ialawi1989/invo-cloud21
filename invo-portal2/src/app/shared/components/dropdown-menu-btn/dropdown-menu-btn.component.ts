import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Input,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { OverlayModule, ConnectedPosition } from '@angular/cdk/overlay';

/**
 * Public item shape. Each entry becomes one row in the popover.
 *
 * `tag` renders a small chip before the label (e.g. CSV / XLSX
 * badge for the import templates); `danger` styles destructive
 * actions in red; `separator: true` renders a thin divider
 * BEFORE the item.
 */
export interface DropdownMenuBtnItem {
  label:      string;
  click:      () => void;
  disabled?:  boolean;
  danger?:    boolean;
  separator?: boolean;
  /** Optional small uppercase section label rendered ABOVE this
   *  item (e.g. "BULK OPERATIONS" before a group of bulk actions).
   *  Combine with `separator: true` to also draw a divider. */
  header?:    string;
  tag?: { label: string; variant?: 'cyan' | 'green' | 'amber' | 'slate' };
  /** Optional inline-SVG path `d` attribute. Leave undefined for
   *  items that don't carry an icon. */
  iconPath?:  string;
  /** `viewBox` the icon path was authored against. Defaults to `'0 0 24 24'`. */
  iconViewBox?: string;
  /** Optional decorative leading icon: an SVG path `d` (24x24, stroke). Rendered in a fixed 18px
   *  slot at the inline-start of the row. When ANY item in the menu has one, items without it keep
   *  an empty 18px slot so labels align; menus with none render exactly as before. */
  leadingIcon?: string;
  /** Mirror the leading icon in RTL (directional glyphs such as arrows). */
  leadingIconFlipRtl?: boolean;
  /** Highlights the row as the active choice (e.g. the current sort field). */
  checked?: boolean;
  /** Trailing direction chevron on a `checked` row (e.g. the current sort direction). */
  trailing?: 'up' | 'down';
  /**
   * One level of cascading submenu (Zoho-style "Sort by ▸"). When present the
   * item becomes non-clickable itself — clicking toggles the flyout instead,
   * and `click` on the parent is never called (pass a no-op).
   */
  children?: DropdownMenuBtnItem[];
}

/**
 * Reusable trigger + popover menu.
 *
 * Drop-in replacement for the hand-rolled split-button + dropdown
 * we'd been duplicating across the app.
 *
 * Caller projects the trigger label/icon as `<ng-content>`; the
 * component owns the open state, chevron rotation, outside-click
 * close, and item rendering. Use `triggerClass` to pass through
 * existing button styling (`btn btn-default`, `btn-primary`, etc.)
 *
 * Two positioning modes:
 *
 * 1. **Default (absolute)** — popover renders inline, positioned
 *    relative to the trigger's wrapper. Cheap, no overlay machinery,
 *    but gets clipped if an ancestor has `overflow: hidden`.
 *
 * 2. **`[appendToBody]="true"`** — popover renders into the CDK
 *    overlay container (a body-level child) via Connected Overlay.
 *    Use this when the trigger lives inside a clipping ancestor
 *    (cards with `overflow: hidden`, scrollable lists, etc.) so
 *    the menu can escape and float above the rest of the UI.
 */
@Component({
  selector: 'app-dropdown-menu-btn',
  standalone: true,
  imports: [CommonModule, TranslateModule, OverlayModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dropdown-menu-btn.component.html',
  styleUrl: './dropdown-menu-btn.component.scss',
})
export class DropdownMenuBtnComponent {
  /** Items rendered in the popover. */
  @Input() items: DropdownMenuBtnItem[] = [];
  /** Popover horizontal alignment relative to the trigger. */
  @Input() align: 'start' | 'end' = 'start';
  /** Class string passed through to the trigger button so the
   *  caller's existing button styling applies. */
  @Input() triggerClass: string = '';
  /** Whether to render the dropdown chevron. */
  @Input() chevron: boolean = true;
  /** Accessible name for icon-only triggers (e.g. the "More actions" kebab). */
  @Input() ariaLabel = '';
  /** Disable the trigger entirely. */
  @Input() disabled: boolean = false;

  /**
   * When true, the popover renders into the CDK overlay container
   * (a body-level element) via Connected Overlay. Use this when
   * the trigger lives inside a clipping ancestor (e.g. a card
   * with `overflow: hidden`, a virtualised list row) so the menu
   * can escape and float above the rest of the UI.
   *
   * Default `false` — keeps the cheap absolute-positioned path
   * for the common case.
   */
  @Input() appendToBody: boolean = false;

  /**
   * Position list passed to CDK overlay. Mirrors the `align`
   * input — `end` flips the popover to the trigger's end edge,
   * `start` to the start edge. The fallback positions let the
   * overlay flip vertically near the viewport edge.
   */
  get overlayPositions(): ConnectedPosition[] {
    return this.align === 'end'
      ? [
          { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top',    offsetY: 6 },
          { originX: 'end', originY: 'top',    overlayX: 'end', overlayY: 'bottom', offsetY: -6 },
        ]
      : [
          { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top',    offsetY: 6 },
          { originX: 'start', originY: 'top',    overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
        ];
  }

  /** True when any item carries a leading icon — then every row reserves the 18px slot. */
  get hasLeadingIcons(): boolean { return this.items.some(i => !!i.leadingIcon); }

  /** Document direction, read when the menu renders (the menu is rebuilt on every open). */
  get isRtl(): boolean { return document.documentElement.getAttribute('dir') === 'rtl'; }

  open = signal<boolean>(false);
  /** Index of the item whose submenu flyout is open, if any. */
  openSub = signal<number | null>(null);

  private host = inject(ElementRef<HTMLElement>);

  toggle(ev: Event): void {
    ev.stopPropagation();
    if (this.disabled) return;
    this.open.update(v => !v);
    this.openSub.set(null);
  }

  toggleSub(index: number, ev: Event): void {
    ev.stopPropagation();
    this.openSub.update(v => (v === index ? null : index));
  }

  /**
   * Hover opens the submenu, like the reference (`dropend` flyout) — click still works via
   * `toggleSub` for touch. A short close delay survives the empty gap between the parent row and
   * the flyout (the pointer briefly leaves every element while crossing it); moving back in before
   * the timeout — including straight into the flyout itself — cancels the close.
   */
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  openSubHover(index: number): void {
    if (this.hoverTimer) { clearTimeout(this.hoverTimer); this.hoverTimer = null; }
    this.openSub.set(index);
  }
  closeSubHover(): void {
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(() => { this.openSub.set(null); this.hoverTimer = null; }, 220);
  }

  pick(item: DropdownMenuBtnItem): void {
    if (item.disabled) return;
    this.open.set(false);
    this.openSub.set(null);
    item.click();
  }

  /** Outside-click close — only relevant for inline mode. The
   *  overlay path uses CDK's transparent backdrop instead. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(ev: MouseEvent): void {
    if (!this.open() || this.appendToBody) return;
    const target = ev.target as Node | null;
    if (target && !this.host.nativeElement.contains(target)) {
      this.open.set(false);
      this.openSub.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) { this.open.set(false); this.openSub.set(null); }
  }
}
