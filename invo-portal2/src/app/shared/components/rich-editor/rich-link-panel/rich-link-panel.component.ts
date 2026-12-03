import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewEncapsulation,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { RichTooltipDirective } from '../directives/rich-tooltip.directive';
import { SearchDropdownComponent } from '@shared/components/dropdown/search-dropdown.component';

/** The five composer-style "Link to" kinds. */
export type RichLinkKind = 'web' | 'section' | 'page' | 'blog' | 'dynamic';

/** Full link configuration the panel edits + emits on Save. */
export interface RichLinkValue {
  kind: RichLinkKind;
  url: string;
  newTab: boolean;
  noReferrer: boolean;
  noFollow: boolean;
  sponsored: boolean;
}

/** A heading inside the document, for the Section picker. */
export interface RichLinkSection { id: string; tag: string; label: string; }

/** A host-provided link target (page / blog post / dynamic item). */
export interface RichLinkTarget { id: string; label: string; url: string; }

export const EMPTY_RICH_LINK: RichLinkValue = {
  kind: 'web', url: '', newTab: true, noReferrer: true, noFollow: false, sponsored: false,
};

/**
 * Shared "Link" editor panel — the single source of truth for link
 * editing behaviour across the rich editor (cell buttons, image
 * figures, and any future consumer). Renders the composer-style form:
 *   • "Link to" kind dropdown (web / section / page / blog / dynamic)
 *   • per-kind target picker (URL input / section list / host lists)
 *   • rel toggles (new tab / noreferrer / nofollow / sponsored)
 *   • Cancel / Save footer
 *
 * Self-contained (ViewEncapsulation.None + own styles) so it looks
 * and behaves identically wherever it's dropped — the host only
 * supplies the initial value + the section/target lists and listens
 * for (save) / (cancel). The header doubles as a drag handle via
 * (headerPointerDown) so the consumer can make the panel draggable.
 *
 * TODO(link-targets): page / blog / dynamic show a "wire the host"
 * note until the consumer binds [pages] / [blogPosts] / [dynamicItems].
 */
@Component({
  selector: 'app-re-link-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RichTooltipDirective, SearchDropdownComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './rich-link-panel.component.scss',
  templateUrl: './rich-link-panel.component.html',
})
export class RichLinkPanelComponent {
  @Input() title = 'Link';
  /** Headings in the document for the Section picker. */
  @Input() sections: RichLinkSection[] = [];
  /** TODO(link-targets): host-provided lists. */
  @Input() pages: RichLinkTarget[] = [];
  @Input() blogPosts: RichLinkTarget[] = [];
  @Input() dynamicItems: RichLinkTarget[] = [];

  /** Seed the working copy from the host's current link state. */
  @Input() set value(v: RichLinkValue | null | undefined) {
    const next = v ?? EMPTY_RICH_LINK;
    this.kind.set(next.kind);
    this.url.set(next.url);
    this.newTab.set(next.newTab);
    this.noReferrer.set(next.noReferrer);
    this.noFollow.set(next.noFollow);
    this.sponsored.set(next.sponsored);
  }

  @Output() save   = new EventEmitter<RichLinkValue>();
  @Output() cancel = new EventEmitter<void>();
  /** Header press — host wires this to its drag-to-move handler. */
  @Output() headerPointerDown = new EventEmitter<MouseEvent>();

  // Working copy (signals) — committed to the host only on Save.
  kind       = signal<RichLinkKind>('web');
  url        = signal<string>('');
  newTab     = signal<boolean>(true);
  noReferrer = signal<boolean>(true);
  noFollow   = signal<boolean>(false);
  sponsored  = signal<boolean>(false);

  readonly kindOptions = [
    { id: 'web',     label: 'Web address' },
    { id: 'section', label: 'Section' },
    { id: 'page',    label: 'Page' },
    { id: 'blog',    label: 'Blog post' },
    { id: 'dynamic', label: 'Dynamic page' },
  ];
  kindDisplay = (v: any): string => v?.label ?? this.kindOptions.find(o => o.id === v)?.label ?? '';
  kindCompare = (a: any, b: any) => (a?.id ?? a) === (b?.id ?? b);
  kindToValue = (i: { id: string; label: string }) => i.id;

  /** Host-provided list for the active kind. */
  activeTargets(): RichLinkTarget[] {
    switch (this.kind()) {
      case 'page':    return this.pages;
      case 'blog':    return this.blogPosts;
      case 'dynamic': return this.dynamicItems;
      default:        return [];
    }
  }

  /** Switching kind clears URLs that don't belong to the new kind so
   *  the user starts fresh (mirrors the editor's pickLinkKind). */
  pickKind(kind: RichLinkKind): void {
    this.kind.set(kind);
    if (kind === 'web') {
      if (this.url().startsWith('#')) this.url.set('');
    } else if (kind === 'section') {
      if (this.url() && !this.url().startsWith('#')) this.url.set('');
    } else {
      this.url.set('');
    }
  }

  onSave(): void {
    this.save.emit({
      kind: this.kind(),
      url: this.url().trim(),
      newTab: this.newTab(),
      noReferrer: this.noReferrer(),
      noFollow: this.noFollow(),
      sponsored: this.sponsored(),
    });
  }
}
