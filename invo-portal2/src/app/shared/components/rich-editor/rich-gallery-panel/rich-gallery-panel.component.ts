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

export type GalleryLayout =
  | 'grid' | 'masonry' | 'collage' | 'thumbnails'
  | 'slideshow' | 'panorama' | 'columns' | 'slider';
export type GalleryRatio = '16:9' | '4:3' | '1:1' | '3:4' | '9:16';

export type GalleryOrientation = 'vertical' | 'horizontal';
export type GalleryScrollDir = 'vertical' | 'horizontal';
export type GalleryThumbPlacement = 'bottom' | 'top' | 'left' | 'right';

export interface GalleryConfig {
  layout: GalleryLayout;
  /** true = Crop (object-fit: cover); false = Fit (contain). */
  crop: boolean;
  ratio: GalleryRatio;
  /** Images per row (grid). */
  cols: number;
  /** Gap between tiles, px (all layouts). */
  spacing: number;
  /** Masonry row height, px. */
  rowHeight: number;
  /** Collage column width, px. */
  columnWidth: number;
  /** Masonry / collage image orientation. */
  orientation: GalleryOrientation;
  /** Collage scroll direction. */
  scrollDir: GalleryScrollDir;
  /** Thumbnails layout — where the thumbnail strip sits. */
  thumbPlacement: GalleryThumbPlacement;
  clickExpand: boolean;
  allowDownload: boolean;
  /** Autoplay (thumbnails/slideshow stage). */
  autoplay: boolean;
  slideDuration: number;
  stopOnClick: boolean;
  stopOnMouse: boolean;
  stopOnMedia: boolean;
  resumeOnClick: boolean;
  resumeOnMouse: boolean;
  resumeOnMedia: boolean;
}
export interface GalleryImage { id: string; url: string; alt: string; mediaId?: string; }

export const DEFAULT_GALLERY_CONFIG: GalleryConfig = {
  layout: 'grid', crop: true, ratio: '1:1', cols: 3,
  spacing: 5, rowHeight: 300, columnWidth: 300,
  orientation: 'horizontal', scrollDir: 'vertical', thumbPlacement: 'bottom',
  clickExpand: true, allowDownload: false,
  autoplay: false, slideDuration: 5000,
  stopOnClick: true, stopOnMouse: false, stopOnMedia: true,
  resumeOnClick: false, resumeOnMouse: false, resumeOnMedia: true,
};

/**
 * Shared gallery editor panel. Three tabs:
 *   • Media   — thumbnail strip with add / remove / reorder + Select all
 *   • Layout  — 8 layout presets + Properties (thumbnail resize, image
 *               ratio, images per row)
 *   • Settings — Click-to-expand / Allow-download toggles
 *
 * Self-contained (ViewEncapsulation.None + own styles) so it behaves
 * identically wherever it's hosted. The host supplies the current
 * config + image list and listens for the granular outputs; the host
 * owns DOM mutation + the media picker (via addImages).
 */
@Component({
  selector: 'app-re-gallery-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RichTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './rich-gallery-panel.component.scss',
  templateUrl: './rich-gallery-panel.component.html',
})
export class RichGalleryPanelComponent {
  @Input() set config(v: GalleryConfig | null | undefined) {
    this.cfg.set({ ...DEFAULT_GALLERY_CONFIG, ...(v ?? {}) });
  }
  @Input() images: GalleryImage[] = [];

  @Output() configChange = new EventEmitter<GalleryConfig>();
  @Output() addImages    = new EventEmitter<void>();
  @Output() removeImage  = new EventEmitter<string>();
  @Output() reorder      = new EventEmitter<{ from: number; to: number }>();
  @Output() selectAll    = new EventEmitter<void>();
  @Output() close        = new EventEmitter<void>();
  @Output() headerPointerDown = new EventEmitter<MouseEvent>();

  tab = signal<'media' | 'layout' | 'settings'>('layout');
  cfg = signal<GalleryConfig>({ ...DEFAULT_GALLERY_CONFIG });
  dragOverIndex = signal<number | null>(null);
  private dragFrom: number | null = null;

  // gallery layout glyphs — raw <path d> data, rendered inline in
  // the template (binding to [attr.d] avoids Angular stripping the SVG
  // that [innerHTML] sanitization would remove).
  readonly layouts: Array<{ id: GalleryLayout; label: string; icon: string }> = [
    { id: 'grid',       label: 'Grid',       icon: 'M3 2h20a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v20h20V3H3zm24-1h20a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H27a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v20h20V3H27zM3 26h20a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V27a1 1 0 0 1 1-1zm0 1v20h20V27H3zm24-1h20a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H27a1 1 0 0 1-1-1V27a1 1 0 0 1 1-1zm0 1v20h20V27H27z' },
    { id: 'masonry',    label: 'Masonry',    icon: 'M3 2h27a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v20h27V3H3zm31-1h13a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H34a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v20h13V3H34zM3 26h13a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V27a1 1 0 0 1 1-1zm0 1v20h13V27H3zm17-1h27a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H20a1 1 0 0 1-1-1V27a1 1 0 0 1 1-1zm0 1v20h27V27H20z' },
    { id: 'collage',    label: 'Collage',    icon: 'M3 2h20a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v20h20V3H3zm24-1h20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H27a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v10h20V3H27zm0 13h8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zm0 1v6h8v-6h-8zm12-1h8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zm0 1v6h8v-6h-8zM3 38h26a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zm0 1v8h26v-8H3zm0-13h26a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zm0 1v8h26v-8H3zm30-1h14a1 1 0 0 1 1 1v20a1 1 0 0 1-1 1H33a1 1 0 0 1-1-1V27a1 1 0 0 1 1-1zm0 1v20h14V27H33z' },
    { id: 'thumbnails', label: 'Thumbnails', icon: 'M3 2h44a1 1 0 0 1 1 1v31a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v31h44V3H3zm0 34h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H3zm16-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H19a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H19zm16-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H35a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H35zM11.32 20.616a.5.5 0 1 1-.64.768l-3-2.5a.5.5 0 0 1 0-.768l3-2.5a.5.5 0 1 1 .64.768L8.781 18.5l2.54 2.116zm27.36-4.232a.5.5 0 1 1 .64-.768l3 2.5a.5.5 0 0 1 0 .768l-3 2.5a.5.5 0 1 1-.64-.768l2.539-2.116-2.54-2.116z' },
    { id: 'slideshow',  label: 'Slideshow',  icon: 'M3 2h44a1 1 0 0 1 1 1v44a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v44h44V3H3zm8.32 24.616a.5.5 0 1 1-.64.768l-3-2.5a.5.5 0 0 1 0-.768l3-2.5a.5.5 0 1 1 .64.768L8.781 25.5l2.54 2.116zm27.36-4.232a.5.5 0 1 1 .64-.768l3 2.5a.5.5 0 0 1 0 .768l-3 2.5a.5.5 0 1 1-.64-.768l2.539-2.116-2.54-2.116z' },
    { id: 'panorama',   label: 'Panorama',   icon: 'M3 2h44a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v14h44V3H3zm0 17h44a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zm0 1v7h44v-7H3zm0 10h44a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V32a1 1 0 0 1 1-1zm0 1v15h44V32H3z' },
    { id: 'columns',    label: 'Columns',    icon: 'M3 2h11a1 1 0 0 1 1 1v44a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v44h11V3H3zm15-1h14a1 1 0 0 1 1 1v44a1 1 0 0 1-1 1H18a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v44h14V3H18zm18-1h11a1 1 0 0 1 1 1v44a1 1 0 0 1-1 1H36a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v44h11V3H36z' },
    // id stays 'slider' (persisted galleries + CSS use it); the label is
    // "Carousel" — a centred slide with prev/next arrows (galleryLayout:4).
    { id: 'slider',     label: 'Carousel',   icon: 'M14 8h22a1 1 0 0 1 1 1v32a1 1 0 0 1-1 1H14a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zm0 1v32h22V9H14zM9 18 3 25 9 32ZM41 18 47 25 41 32Z' },
  ];

  // Ratio swatch box dimensions (visual only).
  readonly ratios: Array<{ id: GalleryRatio; w: number; h: number }> = [
    { id: '16:9', w: 26, h: 15 },
    { id: '4:3',  w: 22, h: 16 },
    { id: '1:1',  w: 18, h: 18 },
    { id: '3:4',  w: 16, h: 22 },
    { id: '9:16', w: 13, h: 24 },
  ];

  /** Thumbnail-placement options for the Thumbnails layout. */
  readonly thumbPlacements: GalleryThumbPlacement[] = ['bottom', 'top', 'left', 'right'];

  /** Placement glyph — a large stage image with prev/next chevrons over
   *  a strip of three thumbnails. Drawn for the BOTTOM case and rotated
   *  per placement (see placementRotation), so one path covers all four. */
  readonly THUMB_PLACEMENT_ICON =
    'M3 2h44a1 1 0 0 1 1 1v31a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm0 1v31h44V3H3zm0 34h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H3zm16-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H19a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H19zm16-1h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H35a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm0 1v9h12v-9H35zM11.32 20.616a.5.5 0 1 1-.64.768l-3-2.5a.5.5 0 0 1 0-.768l3-2.5a.5.5 0 1 1 .64.768L8.781 18.5l2.54 2.116zm27.36-4.232a.5.5 0 1 1 .64-.768l3 2.5a.5.5 0 0 1 0 .768l-3 2.5a.5.5 0 1 1-.64-.768l2.539-2.116-2.54-2.116z';

  /** Rotate the base (bottom-strip) glyph so the strip lands on the
   *  chosen side: bottom→0°, left→90°, top→180°, right→270°. */
  placementRotation(p: GalleryThumbPlacement): string {
    return { bottom: 'none', left: 'rotate(90deg)', top: 'rotate(180deg)', right: 'rotate(270deg)' }[p];
  }

  /** Generic filled-track percentage for a range slider — drives the
   *  --fill gradient stop on `.re-gal-slider`. */
  fill(value: number, min: number, max: number): string {
    const pct = ((value - min) / (max - min)) * 100;
    return `${Math.max(0, Math.min(100, pct))}%`;
  }

  private commit(patch: Partial<GalleryConfig>): void {
    const next = { ...this.cfg(), ...patch };
    this.cfg.set(next);
    this.configChange.emit(next);
  }
  setLayout(layout: GalleryLayout): void { this.commit({ layout }); }
  setCrop(crop: boolean): void { this.commit({ crop }); }
  setRatio(ratio: GalleryRatio): void { this.commit({ ratio }); }
  setCols(v: number): void { this.commit({ cols: Math.max(1, Math.min(6, +v || 1)) }); }
  setSpacing(v: number): void { this.commit({ spacing: Math.max(0, Math.min(40, +v || 0)) }); }
  setRowHeight(v: number): void { this.commit({ rowHeight: Math.max(100, Math.min(600, +v || 100)) }); }
  setColumnWidth(v: number): void { this.commit({ columnWidth: Math.max(100, Math.min(600, +v || 100)) }); }
  setOrientation(orientation: GalleryOrientation): void { this.commit({ orientation }); }
  setScrollDir(scrollDir: GalleryScrollDir): void { this.commit({ scrollDir }); }
  setThumbPlacement(thumbPlacement: GalleryThumbPlacement): void { this.commit({ thumbPlacement }); }
  setClickExpand(v: boolean): void { this.commit({ clickExpand: v }); }
  setAllowDownload(v: boolean): void { this.commit({ allowDownload: v }); }
  setAutoplay(v: boolean): void { this.commit({ autoplay: v }); }
  setDuration(v: number): void { this.commit({ slideDuration: Math.max(1000, Math.min(30000, +v || 5000)) }); }
  setAuto(key: 'stopOnMouse' | 'resumeOnMouse' | 'stopOnClick' | 'resumeOnClick' | 'stopOnMedia' | 'resumeOnMedia', v: boolean): void { this.commit({ [key]: v }); }

  // Drag-to-reorder within the Media strip.
  onDragStart(i: number): void { this.dragFrom = i; }
  onDragOver(ev: DragEvent, i: number): void { ev.preventDefault(); this.dragOverIndex.set(i); }
  onDrop(to: number): void {
    const from = this.dragFrom;
    this.dragOverIndex.set(null);
    this.dragFrom = null;
    if (from === null || from === to) return;
    this.reorder.emit({ from, to });
  }
  onDragEnd(): void { this.dragOverIndex.set(null); this.dragFrom = null; }
}
