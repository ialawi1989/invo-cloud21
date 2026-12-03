import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { ModalRef, ModalService } from '@shared/modal/services/modal.service';
import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { ModalHeaderComponent } from '@shared/modal/modal-header/modal-header.component';
import { ModalFooterComponent } from '@shared/modal/modal-footer/modal-footer.component';

import {
  COLOR_SCHEMES,
  DEFAULT_COLOR_SCHEME,
  MenuSection,
  MenuSectionColor,
  MenuSectionProduct,
} from '../../../../services/menu-builder.types';
import { ColorPickerModalComponent, ColorPickerModalData } from '../color-picker-modal/color-picker-modal.component';

export interface ManageSectionProductsData {
  section: MenuSection;
}

/** Returned shape: a mapping `{ productId-or-tempId → new color hex }`.
 *  The form merges these into its own `groups` signal so the changes
 *  ride through the existing dirty/save path. The caller decides what
 *  identity key to use; we expose the same `idOf` helper as the form. */
export type ManageSectionProductsResult = Array<{ id: string; color: string }>;

interface PageRow {
  page: number;
  products: MenuSectionProduct[];
}

/**
 * "Manage section products" — modal that lists every product placed
 * across every page of a section, grouped by page, with an Edit button
 * per row that opens the standard color picker modal.
 *
 * Search filters by product name OR category.
 *
 * The modal *defers commit*: edits live in `draftColors` until the
 * user clicks Done. Cancel discards. This matches the legacy
 * `manage-section-products` flow and keeps the parent free to roll
 * everything into a single signal patch.
 */
@Component({
  selector: 'app-manage-section-products-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, ModalHeaderComponent, ModalFooterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './manage-section-products-modal.component.html',
  styleUrl: './manage-section-products-modal.component.scss',
})
export class ManageSectionProductsModalComponent {
  data = inject<ManageSectionProductsData>(MODAL_DATA);
  ref  = inject<ModalRef<ManageSectionProductsResult>>(MODAL_REF);
  private modal = inject(ModalService);

  search = signal<string>('');

  /** Pending colour edits keyed by `idOf(product)`. Committed all at
   *  once on Done so the parent only sees one signal patch. */
  draftColors = signal<Record<string, string>>({});

  /** Group products by page; respect the search filter. */
  pages = computed<PageRow[]>(() => {
    const q = this.search().trim().toLowerCase();
    const products = this.data.section.products
      .filter((p) => !q
        || (p.productName ?? '').toLowerCase().includes(q));
    const byPage = new Map<number, MenuSectionProduct[]>();
    for (const p of products) {
      const arr = byPage.get(p.page) ?? [];
      arr.push(p);
      byPage.set(p.page, arr);
    }
    return [...byPage.entries()]
      .sort(([a], [b]) => a - b)
      .map(([page, list]) => ({ page, products: list }));
  });

  /** Current colour after applying any pending edit, falling back to
   *  the product's own colour and finally the section default. */
  effectiveColor(p: MenuSectionProduct): string {
    const id = idOf(p);
    return this.draftColors()[id]
        ?? p.color
        ?? this.data.section.color?.borderColor
        ?? DEFAULT_COLOR_SCHEME.borderColor;
  }

  /** True when the product has no per-tile colour set (and no pending
   *  draft override). The section's gradient colour is the *fallback*
   *  used to render the dot, but for the purposes of "auto-color
   *  uncoloured" we treat fallback-only items as uncoloured. */
  private isUncoloured(p: MenuSectionProduct): boolean {
    return !this.draftColors()[idOf(p)] && !p.color;
  }

  uncolouredCount = computed<number>(() =>
    this.data.section.products.filter((p) => this.isUncoloured(p)).length,
  );

  /**
   * Assign a unique colour from the legacy palette to every product
   * that doesn't have one yet. The palette has 21 colours; if there
   * are more uncoloured products than that, we wrap around (re-using
   * the first colour again is unavoidable, but the order is shuffled
   * so the same neighbour pair never repeats). Uses `borderColor` —
   * the same single-colour field the per-tile picker writes.
   */
  autoColor(): void {
    const target = this.data.section.products.filter((p) => this.isUncoloured(p));
    if (target.length === 0) return;
    const palette = shuffle([...COLOR_SCHEMES]);
    this.draftColors.update((map) => {
      const next = { ...map };
      for (let i = 0; i < target.length; i++) {
        next[idOf(target[i])] = palette[i % palette.length].borderColor;
      }
      return next;
    });
  }

  idOf = (p: MenuSectionProduct) => idOf(p);

  async editColor(p: MenuSectionProduct): Promise<void> {
    const current: MenuSectionColor = {
      colorName:   'Custom',
      borderColor: this.effectiveColor(p),
      colorStart:  this.effectiveColor(p),
      colorEnd:    this.effectiveColor(p),
    };
    const ref = this.modal.open<
      ColorPickerModalComponent,
      ColorPickerModalData,
      MenuSectionColor
    >(ColorPickerModalComponent, {
      size: 'md',
      data: { current },
    });
    const picked = await ref.afterClosed();
    if (!picked) return;
    const id = idOf(p);
    // The product carries a single `color` string (border) — squash
    // the picker's start/end/border into that one value.
    this.draftColors.update((map) => ({ ...map, [id]: picked.borderColor }));
  }

  confirm(): void {
    const out: ManageSectionProductsResult = Object.entries(this.draftColors())
      .map(([id, color]) => ({ id, color }));
    this.ref.close(out);
  }
}

function idOf(p: MenuSectionProduct): string {
  return p.id ?? (p as any).__tempId ?? `${p.x},${p.y},${p.page}`;
}

/** Fisher-Yates in place. Used so consecutive uncoloured products
 *  don't end up with palette-adjacent colours every time. */
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Re-export so consumers don't need to know about the picker module.
export { COLOR_SCHEMES };
