import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output,
  signal, viewChild,
} from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/** A point stored relative to the canvas size, so strokes survive a resize. */
interface Pt { x: number; y: number }

/**
 * Freehand signature box.
 *
 * - Width follows the container (a ResizeObserver re-fits the canvas and redraws
 *   the strokes, which are kept as relative coordinates).
 * - Works with mouse, touch and pen (pointer events, `touch-action: none`).
 * - `changed` emits the PNG data URL after each stroke / undo, and `''` once empty.
 * - `isEmptyChange` emits `true` / `false` whenever emptiness flips, so a parent
 *   can disable its Confirm button without reading the canvas.
 *
 * Moved from `features/e-invoice` so other features (asset acknowledgement) can
 * use it; the `changed` contract is unchanged.
 */
@Component({
  selector: 'app-signature-pad',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslateModule],
  template: `
    <div class="sp" [style.height.px]="height()">
      <canvas #canvas class="sp__canvas"
        [attr.aria-label]="ariaLabel() || null"
        (pointerdown)="down($event)" (pointermove)="move($event)" (pointerup)="up($event)"
        (pointerleave)="up($event)" (pointercancel)="up($event)"></canvas>
      <div class="sp__tools">
        <button type="button" class="sp__btn" [disabled]="isEmpty()" (click)="undo()">{{ 'COMMON.UNDO' | translate }}</button>
        <button type="button" class="sp__btn" [disabled]="isEmpty()" (click)="clear()">{{ 'COMMON.CLEAR' | translate }}</button>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; }
    .sp { position: relative; width: 100%; }
    .sp__canvas { width: 100%; height: 100%; background: var(--ui-surface); border: 1px dashed var(--ui-line-strong); border-radius: 12px; touch-action: none; cursor: crosshair; display: block; }
    .sp__tools { position: absolute; top: 8px; inset-inline-end: 8px; display: flex; gap: 6px; }
    .sp__btn { height: 30px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--ui-line); background: var(--ui-surface); color: var(--ui-text-4); font-size: 12px; cursor: pointer; }
    .sp__btn:hover:not(:disabled) { background: var(--ui-surface-1); }
    .sp__btn:disabled { opacity: .5; cursor: default; }
  `],
})
export class SignaturePadComponent {
  /** Canvas height in CSS px. */
  height = input(220);
  ariaLabel = input<string>('');

  changed = output<string>();
  isEmptyChange = output<boolean>();

  private canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private destroyRef = inject(DestroyRef);

  private strokes: Pt[][] = [];
  private current: Pt[] | null = null;
  private activePointer: number | null = null;
  private readonly strokeCount = signal(0);
  readonly isEmpty = computed(() => this.strokeCount() === 0);

  constructor() {
    afterNextRender(() => {
      this.fit();
      // Absent in some test environments; the pad still works at its first size.
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.fit());
      ro.observe(this.canvas().nativeElement);
      this.destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  /** Match the backing store to the displayed size, then redraw. */
  private fit(): void {
    const c = this.canvas().nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    const ratio = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    this.redraw();
  }

  private ctx(): CanvasRenderingContext2D {
    const c = this.canvas().nativeElement;
    const ctx = c.getContext('2d')!;
    const ratio = c.width / (c.clientWidth || c.width || 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    return ctx;
  }

  private redraw(): void {
    const c = this.canvas().nativeElement;
    const ctx = this.ctx();
    ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
    const all = this.current ? [...this.strokes, this.current] : this.strokes;
    for (const s of all) this.drawStroke(ctx, s);
  }

  private drawStroke(ctx: CanvasRenderingContext2D, s: Pt[]): void {
    const c = this.canvas().nativeElement;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!s.length) return;
    ctx.beginPath();
    ctx.moveTo(s[0].x * w, s[0].y * h);
    if (s.length === 1) ctx.lineTo(s[0].x * w + 0.01, s[0].y * h + 0.01);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x * w, s[i].y * h);
    ctx.stroke();
  }

  private point(ev: PointerEvent): Pt {
    const c = this.canvas().nativeElement;
    const r = c.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / (r.width || 1), y: (ev.clientY - r.top) / (r.height || 1) };
  }

  down(ev: PointerEvent): void {
    if (this.activePointer !== null) return; // ignore a second finger / palm
    this.activePointer = ev.pointerId;
    this.current = [this.point(ev)];
    (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
    this.redraw();
  }

  move(ev: PointerEvent): void {
    if (!this.current || ev.pointerId !== this.activePointer) return;
    this.current.push(this.point(ev));
    this.redraw();
  }

  up(ev: PointerEvent): void {
    if (!this.current || ev.pointerId !== this.activePointer) return;
    this.strokes.push(this.current);
    this.current = null;
    this.activePointer = null;
    this.commit();
  }

  undo(): void {
    if (!this.strokes.length) return;
    this.strokes.pop();
    this.redraw();
    this.commit();
  }

  clear(): void {
    if (!this.strokes.length && !this.current) return;
    this.strokes = [];
    this.current = null;
    this.activePointer = null;
    this.redraw();
    this.commit();
  }

  private commit(): void {
    const wasEmpty = this.isEmpty();
    this.strokeCount.set(this.strokes.length);
    if (wasEmpty !== this.isEmpty()) this.isEmptyChange.emit(this.isEmpty());
    this.changed.emit(this.strokes.length ? this.canvas().nativeElement.toDataURL('image/png') : '');
  }
}
