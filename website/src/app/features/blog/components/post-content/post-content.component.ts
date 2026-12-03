import {
  Component, Input, ChangeDetectionStrategy, OnChanges, SimpleChanges,
  inject, signal, PLATFORM_ID, HostListener, ElementRef, AfterViewChecked, OnDestroy,
} from '@angular/core';
import { CommonModule, isPlatformBrowser, DOCUMENT } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { linkifyHashtags } from '../../utils/hashtag-linker';
import { BlogSettingsService } from '../../services/blog-settings.service';
import { neutralizeEditable } from '../../utils/neutralize-editable';
import { normalizeGalleryHtml } from '../../utils/normalize-gallery';
import { normalizeLinkHrefs } from '../../utils/normalize-links';

interface LightboxItem { src: string; alt: string; download: boolean; }
interface LightboxState { items: LightboxItem[]; index: number; }

/**
 * Renders post HTML with hashtag auto-linking applied. We trust the
 * backend to sanitise editor output (the dashboard uses a curated
 * rich-text editor) and use `bypassSecurityTrustHtml` so the rendered
 * markup survives Angular's sanitiser intact. If your backend doesn't
 * sanitise, do it server-side before serving — never disable trust
 * client-side without that guarantee.
 */
@Component({
  selector: 'app-post-content',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  templateUrl: './post-content.component.html',
  styleUrl: './post-content.component.css',
})
export class PostContentComponent implements OnChanges, AfterViewChecked, OnDestroy {
  @Input({ required: true }) html = '';
  @Input({ required: true }) lang = 'en';

  private sanitizer = inject(DomSanitizer);
  private platformId = inject(PLATFORM_ID);
  private isBrowser = isPlatformBrowser(this.platformId);
  private doc = inject(DOCUMENT);
  private settings = inject(BlogSettingsService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Content we've already enhanced — re-runs only when it changes. */
  private enhancedFor: string | null = null;
  /** ResizeObservers wired to justified galleries (disconnected on re-enhance). */
  private observers: ResizeObserver[] = [];
  /** Autoplay timers (cleared on re-enhance / destroy). */
  private timers: number[] = [];
  safe: SafeHtml = '';

  /** Open lightbox state, or null when closed. */
  lb = signal<LightboxState | null>(null);
  /** Last navigation direction (1 = next, -1 = prev) — drives the slide. */
  slideDir = signal<1 | -1>(1);

  ngOnChanges(_: SimpleChanges): void {
    // Tag hrefs follow the same lang-less-for-default rule as every other blog
    // link (see BlogSettingsService.blogLink).
    const linked = linkifyHashtags(this.html, (tag) =>
      this.settings.blogLink(this.lang, 'tag', encodeURIComponent(tag)).join('/').replace('//', '/'));
    // Render strictly read-only (no contenteditable / live form controls)
    // and strip the editor's baked-in gallery tile sizing so the site's
    // responsive layout CSS applies.
    this.safe = this.sanitizer.bypassSecurityTrustHtml(
      normalizeLinkHrefs(normalizeGalleryHtml(neutralizeEditable(linked))),
    );
  }

  ngAfterViewChecked(): void {
    // Enhance the freshly-rendered innerHTML once per content change
    // (browser only). Adds nav arrows to scroll-based galleries; the
    // lightbox already handles image clicks for every layout.
    if (!this.isBrowser || this.enhancedFor === this.html) return;
    this.enhancedFor = this.html;
    this.enhanceGalleries();
  }

  /** Enhance the rendered galleries: JS justified-rows layout for masonry
   *  (Wix-style) and prev/next arrows on scroll-based layouts. Operates on
   *  the innerHTML DOM directly. */
  private enhanceGalleries(): void {
    // Drop observers + timers from the previous content before re-wiring.
    this.observers.forEach(o => o.disconnect());
    this.observers = [];
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];

    const root = this.host.nativeElement;

    // Justified rows — masonry-horizontal AND collage (vertical scroll +
    // horizontal orientation). Skip masonry-vertical (Pinterest CSS).
    const justifiedSel =
      '.re-gallery--masonry:not([data-orientation="vertical"]), ' +
      '.re-gallery--collage[data-orientation="horizontal"]:not([data-scroll-dir="horizontal"])';
    root.querySelectorAll<HTMLElement>(justifiedSel).forEach(g => {
      this.layoutMasonry(g);
      // Re-layout only when the WIDTH changes — setting item heights also
      // resizes the container, which would otherwise loop the observer.
      let lastW = g.clientWidth;
      const ro = new ResizeObserver(() => {
        const w = g.clientWidth;
        if (w === lastW) return;
        lastW = w;
        this.layoutMasonry(g);
      });
      ro.observe(g);
      this.observers.push(ro);
    });

    // Horizontal layouts → Swiper-style transform slider (buildSwiper).
    // Bail-safe: it measures the native tile sizes and only upgrades when
    // they're known, retrying on image load — so it can't break the layout.
    const scrollSel = '.re-gallery--carousel, .re-gallery--slider, .re-gallery--columns, .re-gallery--collage[data-scroll-dir="horizontal"]';
    root.querySelectorAll<HTMLElement>(scrollSel).forEach(g => {
      if (g.dataset['swiper'] === '1') return;
      const tryBuild = () => this.buildSwiper(g);
      tryBuild();
      if (g.dataset['swiper'] !== '1') {
        g.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', tryBuild, { once: true }); });
        requestAnimationFrame(tryBuild);
        setTimeout(tryBuild, 250);
      }
    });

    // Thumbnails — interactive stage + clickable thumbnail strip.
    // Thumbnails (stage + thumb strip) and Slideshow (stage only) both use
    // the big-image stage slider.
    root.querySelectorAll<HTMLElement>('.re-gallery--thumbnails, .re-gallery--slideshow').forEach(g => this.buildThumbnails(g));
  }

  /** Wix-style justified masonry: pack images into rows at the target row
   *  height, then scale each row to fill the container width exactly.
   *  Heights vary by the images' aspect ratios. Re-runs on resize/load. */
  /**
   * Swiper-style transform slider for a horizontal gallery.
   *
   * Measures the tile sizes the per-layout CSS already produced, freezes
   * them as explicit px, then drives a translated `.re-gal-track`. Because
   * the tiles carry hard pixel sizes (not the `height:100%`/`width:auto`
   * chain that collapses once wrapped), the layout can't break. Bail-safe:
   * if the tiles aren't laid out yet (0 size / images loading) it makes NO
   * DOM change and returns — the caller retries on image load + rAF, so a
   * not-ready gallery just stays in its native CSS layout meanwhile.
   */
  private buildSwiper(g: HTMLElement): void {
    if (g.dataset['swiper'] === '1' || !g.parentElement) return;
    const items = (Array.from(g.children) as HTMLElement[]).filter(c => c.classList?.contains('re-gallery-item'));
    if (!items.length) return;

    const imgEls = items.map(it => it.querySelector('img') as HTMLImageElement | null);
    // Columns use a FIXED column width, so they don't need natural image sizes
    // and can build immediately; every other strip sizes each tile by its
    // image aspect, so it must wait until the images have loaded.
    const isColumns = g.classList.contains('re-gallery--columns');
    if (!isColumns && imgEls.some(im => !im || !im.complete || !im.naturalWidth)) return;

    // Size from STABLE inputs so a cold refresh and an HMR rebuild agree:
    // the row height from the gallery's own CSS-driven box, and each image's
    // natural aspect (modern browsers report it EXIF-corrected). Measuring
    // item rects mid-load was racy → tiles came out huge on a cold refresh.
    const tileH = Math.round(g.getBoundingClientRect().height);
    if (tileH < 8) return;   // not laid out yet → retry later
    const colW = Math.round(parseFloat(getComputedStyle(g).getPropertyValue('--re-gal-col-w')) || 200);
    const widths = imgEls.map(im => isColumns ? colW : Math.round(((im?.naturalWidth || 1) / (im?.naturalHeight || 1)) * tileH));
    if (widths.some(w => w < 4)) return;

    g.dataset['swiper'] = '1';

    const wrap = this.doc.createElement('div');
    wrap.className = 're-gal-wrap';
    g.parentElement.insertBefore(wrap, g);
    wrap.appendChild(g);

    const track = this.doc.createElement('div');
    track.className = 're-gal-track';
    items.forEach((it, i) => {
      it.style.setProperty('flex', '0 0 auto', 'important');
      it.style.setProperty('width', `${widths[i]}px`, 'important');
      it.style.setProperty('height', `${tileH}px`, 'important');
      track.appendChild(it);
    });
    g.appendChild(track);
    g.classList.add('re-gal-swiper');
    g.style.height = `${tileH}px`;
    g.querySelectorAll('img').forEach(im => im.setAttribute('draggable', 'false'));

    // Measure the REAL laid-out track (transform is still identity here) so
    // the snap points + scroll extent include flex gaps/margins exactly —
    // otherwise a cumulative estimate lets it over-scroll past the last tile.
    const trackLeft = track.getBoundingClientRect().left;
    const starts = items.map(it => Math.round(it.getBoundingClientRect().left - trackLeft));
    const trackW = Math.round(track.scrollWidth);

    let offset = 0;
    let maxOffset = Math.min(0, g.clientWidth - trackW);
    const clamp = (x: number) => Math.max(maxOffset, Math.min(0, x));
    const draw = (animate: boolean) => {
      track.style.transition = animate ? 'transform .42s cubic-bezier(.22, .61, .36, 1)' : 'none';
      track.style.transform = `translate3d(${Math.round(offset)}px, 0, 0)`;
    };
    const targets = () => starts.map(s => clamp(-s));

    const arrow = (flip: boolean) =>
      `<svg width="22" height="36" viewBox="0 0 23 39"${flip ? ' style="transform:scaleX(-1)"' : ''}>` +
      `<path fill="#2F2E2E" d="M857.005,231.479L858.5,230l18.124,18-18.127,18-1.49-1.48L873.638,248Z" transform="translate(-855 -230)"/></svg>`;
    const prev = this.doc.createElement('button');
    const next = this.doc.createElement('button');
    const syncArrows = () => {
      const noScroll = maxOffset >= -1;
      prev.classList.toggle('re-gal-arrow--off', noScroll || offset >= -1);
      next.classList.toggle('re-gal-arrow--off', noScroll || offset <= maxOffset + 1);
    };
    const step = (dir: -1 | 1) => {
      const t = targets();
      let target: number;
      if (dir > 0) { const c = t.filter(o => o < offset - 1); target = c.length ? Math.max(...c) : maxOffset; }
      else { const c = t.filter(o => o > offset + 1); target = c.length ? Math.min(...c) : 0; }
      offset = clamp(target); draw(true); syncArrows();
    };
    const snap = () => {
      const t = targets();
      let best = t.length ? t[0] : 0;
      for (const o of t) if (Math.abs(o - offset) < Math.abs(best - offset)) best = o;
      offset = clamp(best); draw(true); syncArrows();
    };
    ([[prev, -1], [next, 1]] as [HTMLButtonElement, -1 | 1][]).forEach(([btn, d]) => {
      btn.type = 'button';
      btn.className = `re-gal-arrow re-gal-arrow--${d < 0 ? 'prev' : 'next'}`;
      btn.style.top = `${Math.round(tileH / 2)}px`;   // centre on the gallery, not the wrap
      btn.setAttribute('aria-label', d < 0 ? 'Previous' : 'Next');
      btn.innerHTML = arrow(d < 0);
      btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); step(d); });
      wrap.appendChild(btn);
    });

    // Drag: track follows the pointer 1:1 with edge resistance; on release
    // project momentum, then ease-snap to the nearest slide.
    let down = false, moved = false, startX = 0, startOff = 0, lastX = 0, vel = 0;
    g.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      down = true; moved = false; startX = lastX = e.clientX; startOff = offset; vel = 0;
      track.style.transition = 'none';
      // Capture deferred to the first real move so a TAP reaches the image
      // and opens the lightbox (capture would steal the click).
    });
    g.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) <= 4) return;
        moved = true;
        g.classList.add('re-gal-dragging');
        try { g.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      vel = e.clientX - lastX; lastX = e.clientX;
      let x = startOff + dx;
      if (x > 0) x *= 0.35;
      else if (x < maxOffset) x = maxOffset + (x - maxOffset) * 0.35;
      offset = x; draw(false);
    });
    const end = (e?: PointerEvent) => {
      if (!down) return;
      down = false;
      if (e) { try { g.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }
      g.classList.remove('re-gal-dragging');
      offset = clamp(offset + vel * 6);
      snap();
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);

    const ro = new ResizeObserver(() => {
      maxOffset = Math.min(0, g.clientWidth - trackW);
      offset = clamp(offset); draw(false); syncArrows();
    });
    ro.observe(g);
    this.observers.push(ro);
    draw(false);
    syncArrows();
  }

  /**
   * Interactive Thumbnails layout: promote the active image to a large
   * stage and show the rest as a clickable thumbnail strip — click a thumb
   * (or the arrows) to swap the stage. Placement (bottom/top/left/right) is
   * CSS-driven via data-thumb-placement; this owns the active state + arrow
   * positioning. Only the stage image opens the lightbox; thumb clicks just
   * switch the active image.
   */
  private buildThumbnails(g: HTMLElement): void {
    if (g.dataset['thumbs'] === '1') return;
    const items = Array.from(g.querySelectorAll<HTMLElement>(':scope > .re-gallery-item'));
    if (!items.length) return;
    g.dataset['thumbs'] = '1';

    const thumbImgs = items.map(it => it.querySelector('img') as HTMLImageElement | null);
    const srcOf = (im: HTMLImageElement | null) => im?.getAttribute('src') || im?.currentSrc || '';
    const N = items.length;
    let active = parseInt(g.dataset['active'] || '0', 10);
    if (isNaN(active) || active < 0 || active >= N) active = 0;

    const figure = g.closest('figure.re-embed-figure') as HTMLElement | null;
    const allowDownload = figure?.getAttribute('data-allow-download') === 'true';

    // ── Stage: a one-image-per-view DRAGGABLE slider (swipe to change). ──
    const stage = this.doc.createElement('div');
    stage.className = 're-thumb-stage';
    const stageTrack = this.doc.createElement('div');
    stageTrack.className = 're-thumb-stage-track';
    thumbImgs.forEach(im => {
      const slide = this.doc.createElement('div');
      slide.className = 're-thumb-slide';
      const img = this.doc.createElement('img');
      img.src = srcOf(im); img.alt = im?.alt || ''; img.draggable = false;
      slide.appendChild(img);
      stageTrack.appendChild(slide);
    });
    stage.appendChild(stageTrack);
    g.insertBefore(stage, items[0]);

    // ── Thumb strip: clickable thumbs in a transform track, slid by its own
    //    prev/next arrows (no scrollbar). Vertical for left/right. SLIDESHOW
    //    has no strip — just the big stage. ──
    const isSlideshow = g.classList.contains('re-gallery--slideshow');
    let scroller: { reveal: (el: HTMLElement) => void } | null = null;
    const stripWrap = this.doc.createElement('div');
    if (!isSlideshow) {
      const vertical = g.dataset['thumbPlacement'] === 'left' || g.dataset['thumbPlacement'] === 'right';
      stripWrap.className = 're-thumb-strip-wrap' + (vertical ? ' re-thumb-strip-wrap--v' : '');
      const strip = this.doc.createElement('div');
      strip.className = 're-thumb-strip' + (vertical ? ' re-thumb-strip--v' : '');
      const track = this.doc.createElement('div');
      track.className = 're-thumb-track';
      items.forEach(it => { it.querySelectorAll('img').forEach(im => im.setAttribute('draggable', 'false')); track.appendChild(it); });
      strip.appendChild(track);
      stripWrap.appendChild(strip);
      g.appendChild(stripWrap);
      scroller = this.attachThumbStripScroller(strip, track, stripWrap, vertical);
    } else {
      // Slideshow: the original tiles aren't shown (the stage slides are);
      // drop them so they don't render under the stage.
      items.forEach(it => it.remove());
    }

    const W = () => stage.clientWidth || 1;
    const drawStage = (anim: boolean, px: number) => {
      stageTrack.style.transition = anim ? 'transform .38s cubic-bezier(.22, .61, .36, 1)' : 'none';
      stageTrack.style.transform = `translate3d(${Math.round(px)}px, 0, 0)`;
    };
    const revealThumb = () => scroller?.reveal(items[active]);
    const goTo = (i: number, anim = true) => {
      active = Math.max(0, Math.min(N - 1, i));
      drawStage(anim, -active * W());
      items.forEach((it, idx) => it.classList.toggle('is-active', idx === active));
      g.dataset['active'] = String(active);
      revealThumb();
    };

    // Thumb click → jump to that image.
    items.forEach((it, i) => it.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); goTo(i); }));

    // Stage drag → change slide (one per view), with edge resistance.
    let down = false, moved = false, startX = 0, lastX = 0, vel = 0;
    stage.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      // Don't start a drag (which captures the pointer and steals the click)
      // when pressing the arrows or the enlarge button.
      if ((e.target as HTMLElement).closest('.re-thumb-nav, .re-thumb-expand')) return;
      down = true; moved = false; startX = lastX = e.clientX; vel = 0;
      drawStage(false, -active * W());
      stage.classList.add('re-thumb-dragging');
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    stage.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 4) moved = true;
      vel = e.clientX - lastX; lastX = e.clientX;
      const min = -(N - 1) * W();
      let px = -active * W() + dx;
      if (px > 0) px *= 0.35; else if (px < min) px = min + (px - min) * 0.35;
      drawStage(false, px);
    });
    const endStage = (e?: PointerEvent) => {
      if (!down) return;
      down = false;
      if (e) { try { stage.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }
      stage.classList.remove('re-thumb-dragging');
      const dx = lastX - startX, thr = W() * 0.18;
      if (dx <= -thr || vel < -6) goTo(active + 1);
      else if (dx >= thr || vel > 6) goTo(active - 1);
      else goTo(active);   // snap back
    };
    stage.addEventListener('pointerup', endStage);
    stage.addEventListener('pointercancel', endStage);

    const openLightbox = () => {
      const lbItems: LightboxItem[] = thumbImgs.map(im => ({ src: srcOf(im), alt: im?.alt || '', download: allowDownload }));
      this.lb.set({ items: lbItems, index: active });
      this.lockScroll(true);
    };
    // The stage image itself never opens the lightbox (drag/swipe only);
    // always stop the click so it doesn't bubble to the global handler.
    stage.addEventListener('click', e => { e.stopPropagation(); if (moved) { e.preventDefault(); moved = false; } });

    // Enlarge button (top-right of the stage) — the ONLY way to open the lightbox.
    const expandBtn = this.doc.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 're-thumb-expand';
    expandBtn.setAttribute('aria-label', 'Expand image');
    expandBtn.innerHTML = `<svg width="17" height="17" viewBox="0 0 19 19" xmlns="http://www.w3.org/2000/svg"><path fill="#2F2E2E" fill-rule="nonzero" d="M15.071 8.371V4.585l-4.355 4.356a.2.2 0 0 1-.283 0l-.374-.374a.2.2 0 0 1 0-.283l4.356-4.355h-3.786a.2.2 0 0 1-.2-.2V3.2c0-.11.09-.2.2-.2H16v5.371a.2.2 0 0 1-.2.2h-.529a.2.2 0 0 1-.2-.2zm-6.5 6.9v.529a.2.2 0 0 1-.2.2H3v-5.371c0-.11.09-.2.2-.2h.529c.11 0 .2.09.2.2v3.786l4.355-4.356a.2.2 0 0 1 .283 0l.374.374a.2.2 0 0 1 0 .283L4.585 15.07h3.786c.11 0 .2.09.2.2z"/></svg>`;
    expandBtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); openLightbox(); });
    stage.appendChild(expandBtn);

    // Prev/next arrows on the stage.
    if (N > 1) {
      const chevron = (flip: boolean) =>
        `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${flip ? ' style="transform:scaleX(-1)"' : ''}><polyline points="9 18 15 12 9 6"/></svg>`;
      ([-1, 1] as const).forEach(dir => {
        const b = this.doc.createElement('button');
        b.type = 'button';
        b.className = `re-thumb-nav re-thumb-nav--${dir < 0 ? 'prev' : 'next'}`;
        b.setAttribute('aria-label', dir < 0 ? 'Previous' : 'Next');
        b.innerHTML = chevron(dir < 0);
        b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); goTo(active + dir); });
        stage.appendChild(b);
      });
    }

    goTo(active, false);
    const ro = new ResizeObserver(() => drawStage(false, -active * W()));
    ro.observe(stage);
    this.observers.push(ro);

    // ── Autoplay (data-driven from the editor settings). ──
    const flag = (key: string, attr: string, def: boolean): boolean => {
      const v = g.dataset[key] ?? figure?.getAttribute(attr) ?? undefined;
      return v === undefined ? def : (v === 'true' || v === 'on');
    };
    if (N > 1 && flag('autoplay', 'data-autoplay', false)) {
      const dur = Math.max(1000, parseInt(g.dataset['slideDuration'] || figure?.getAttribute('data-slide-duration') || '5000', 10) || 5000);
      const stopMouse = flag('stopOnMouse', 'data-stop-on-mouse', true);
      const resumeMouse = flag('resumeOnMouse', 'data-resume-on-mouse', true);
      const stopClick = flag('stopOnClick', 'data-stop-on-click', true);
      const resumeClick = flag('resumeOnClick', 'data-resume-on-click', false);
      let timer = 0, halted = false;
      const start = () => { if (timer || halted) return; timer = window.setInterval(() => goTo((active + 1) % N), dur); this.timers.push(timer); };
      const stop = () => { if (timer) { clearInterval(timer); this.timers = this.timers.filter(t => t !== timer); timer = 0; } };
      if (stopMouse) {
        stage.addEventListener('pointerenter', stop);
        stage.addEventListener('pointerleave', () => { if (resumeMouse && !halted) start(); });
      }
      if (stopClick) {
        const onInteract = () => { stop(); if (!resumeClick) halted = true; };
        stage.addEventListener('pointerdown', onInteract);
        stripWrap.addEventListener('pointerdown', onInteract);
      }
      start();
    }
  }

  /** Slide a thumbnail strip with prev/next arrows (no scrollbar, no drag).
   *  Works horizontally (bottom/top) or vertically (left/right). Arrows hide
   *  at the ends; `reveal` scrolls the active thumb into view. */
  private attachThumbStripScroller(strip: HTMLElement, track: HTMLElement, wrap: HTMLElement, vertical: boolean): { reveal: (el: HTMLElement) => void } {
    let offset = 0;
    const vpSize = () => vertical ? strip.clientHeight : strip.clientWidth;
    const trSize = () => vertical ? track.scrollHeight : track.scrollWidth;
    const maxOff = () => Math.min(0, vpSize() - trSize());
    const clamp = (x: number) => Math.max(maxOff(), Math.min(0, x));
    const draw = (anim: boolean) => {
      track.style.transition = anim ? 'transform .32s cubic-bezier(.22, .61, .36, 1)' : 'none';
      track.style.transform = vertical ? `translate3d(0, ${Math.round(offset)}px, 0)` : `translate3d(${Math.round(offset)}px, 0, 0)`;
    };
    const pts = (flip: boolean) => vertical
      ? (flip ? '6 15 12 9 18 15' : '6 9 12 15 18 9')   // up / down
      : (flip ? '15 18 9 12 15 6' : '9 18 15 12 9 6');  // left / right
    const mk = (dir: -1 | 1) => {
      const b = this.doc.createElement('button');
      b.type = 'button';
      b.className = `re-thumb-strip-nav re-thumb-strip-nav--${dir < 0 ? 'prev' : 'next'}`;
      b.setAttribute('aria-label', dir < 0 ? 'Previous' : 'Next');
      b.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="${pts(dir < 0)}"/></svg>`;
      // next (dir +1) scrolls content the other way → offset goes negative.
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); offset = clamp(offset - dir * vpSize() * 0.8); draw(true); sync(); });
      return b;
    };
    const prev = mk(-1), next = mk(1);
    wrap.appendChild(prev); wrap.appendChild(next);
    const sync = () => {
      const none = maxOff() >= -1;
      prev.classList.toggle('re-thumb-strip-nav--off', none || offset >= -1);
      next.classList.toggle('re-thumb-strip-nav--off', none || offset <= maxOff() + 1);
    };
    const ro = new ResizeObserver(() => { offset = clamp(offset); draw(false); sync(); });
    ro.observe(strip);
    this.observers.push(ro);
    strip.querySelectorAll('img').forEach(im => { if (!im.complete) im.addEventListener('load', sync, { once: true }); });
    sync();

    // Drag-to-browse the strip (with momentum). A real drag suppresses the
    // thumb click so it doesn't select. The axis follows the orientation.
    const axis = (e: PointerEvent) => vertical ? e.clientY : e.clientX;
    let down = false, moved = false, start = 0, startOff = 0, last = 0, vel = 0, raf = 0;
    const stopM = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    strip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      stopM(); down = true; moved = false; start = last = axis(e); startOff = offset; vel = 0;
      // NOTE: capture is deferred to the first real move (below) so a plain
      // click still reaches the thumb (capture would steal the click).
    });
    strip.addEventListener('pointermove', e => {
      if (!down) return;
      const d = axis(e) - start;
      if (!moved) {
        if (Math.abs(d) <= 4) return;
        moved = true;
        strip.classList.add('re-thumb-strip--drag');
        try { strip.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      vel = axis(e) - last; last = axis(e);
      const mx = maxOff();
      let x = startOff + d;
      if (x > 0) x *= 0.35; else if (x < mx) x = mx + (x - mx) * 0.35;
      offset = x; draw(false);
    });
    const endDrag = (e?: PointerEvent) => {
      if (!down) return;
      down = false;
      if (e) { try { strip.releasePointerCapture(e.pointerId); } catch { /* ignore */ } }
      strip.classList.remove('re-thumb-strip--drag');
      if (Math.abs(vel) > 1) {
        let v = vel;
        const tick = () => {
          offset += v; v *= 0.92;
          const mx = maxOff();
          if (offset > 0) { offset = 0; v = 0; } else if (offset < mx) { offset = mx; v = 0; }
          draw(false); sync();
          raf = Math.abs(v) > 0.4 ? requestAnimationFrame(tick) : 0;
        };
        raf = requestAnimationFrame(tick);
      } else { offset = clamp(offset); draw(true); sync(); }
    };
    strip.addEventListener('pointerup', endDrag);
    strip.addEventListener('pointercancel', endDrag);
    strip.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);

    const reveal = (el: HTMLElement) => {
      const sr = strip.getBoundingClientRect(), er = el.getBoundingClientRect();
      let d = 0;
      if (vertical) {
        if (er.top < sr.top + 4) d = sr.top - er.top + 8;
        else if (er.bottom > sr.bottom - 4) d = sr.bottom - er.bottom - 8;
      } else {
        if (er.left < sr.left + 4) d = sr.left - er.left + 8;
        else if (er.right > sr.right - 4) d = sr.right - er.right - 8;
      }
      if (d) { offset = clamp(offset + d); draw(true); sync(); }
    };
    return { reveal };
  }

  private layoutMasonry(g: HTMLElement): void {
    const items = Array.from(g.querySelectorAll<HTMLElement>('.re-gallery-item'));
    if (!items.length) return;
    const W = g.clientWidth;
    if (!W) return;

    const cs = getComputedStyle(g);
    const gap = parseFloat(cs.getPropertyValue('--re-gal-gap')) || 8;
    const fig = g.closest('figure');
    const targetH = parseFloat(cs.getPropertyValue('--re-gal-row-h'))
      || parseFloat(fig?.getAttribute('data-row-height') || g.getAttribute('data-row-height') || '')
      || 300;

    // Need natural dimensions; re-run once any pending image loads.
    let pending = false;
    const aspectOf = (it: HTMLElement): number => {
      const im = it.querySelector('img') as HTMLImageElement | null;
      if (im && !im.naturalWidth) {
        pending = true;
        im.addEventListener('load', () => this.layoutMasonry(g), { once: true });
      }
      return im?.naturalWidth && im?.naturalHeight ? im.naturalWidth / im.naturalHeight : 1.5;
    };

    // Make the container a wrapping flex row and clear any column layout.
    g.style.display = 'flex';
    g.style.flexWrap = 'wrap';
    g.style.alignContent = 'flex-start';
    g.style.columnCount = '';
    g.style.gap = `${gap}px`;

    // Greedily build rows, then scale each to fill the width.
    const rows: { items: HTMLElement[]; aspects: number[]; sum: number }[] = [];
    let cur = { items: [] as HTMLElement[], aspects: [] as number[], sum: 0 };
    for (const it of items) {
      const a = aspectOf(it);
      const w = a * targetH;
      if (cur.items.length && cur.sum + w + gap * cur.items.length > W) {
        rows.push(cur);
        cur = { items: [], aspects: [], sum: 0 };
      }
      cur.items.push(it); cur.aspects.push(a); cur.sum += w;
    }
    if (cur.items.length) rows.push(cur);

    for (const row of rows) {
      const n = row.items.length;
      const avail = W - gap * (n - 1);
      const rowH = Math.max(40, targetH * (avail / row.sum));
      let used = 0;
      row.items.forEach((it, j) => {
        let w = Math.floor(row.aspects[j] * rowH);
        if (j === n - 1) w = Math.max(1, Math.round(avail - used));
        used += w;
        it.style.flex = '0 0 auto';
        it.style.margin = '0';
        it.style.width = `${w}px`;
        it.style.height = `${Math.round(rowH)}px`;
        it.style.overflow = 'hidden';
        it.style.borderRadius = '10px';
        const im = it.querySelector('img') as HTMLImageElement | null;
        if (im) { im.style.width = '100%'; im.style.height = '100%'; im.style.objectFit = 'cover'; im.style.display = 'block'; }
      });
    }
    void pending;
  }

  /** Delegated click handler for the rendered (innerHTML) content:
   *  toggles accordions and opens the image/gallery lightbox. Links and
   *  other clicks fall through untouched. Browser-only. */
  onClick(ev: MouseEvent): void {
    if (!this.isBrowser) return;
    const el = ev.target as HTMLElement | null;
    if (!el) return;

    // ── Accordion / expandable (re-expand) ──
    const head = el.closest('.re-expand__head') as HTMLElement | null;
    if (head) {
      const item = head.closest('.re-expand') as HTMLElement | null;
      if (item) {
        const group = item.closest('.re-expand-group');
        const willOpen = item.getAttribute('data-open') !== 'true';
        // "single" groups keep at most one item open.
        if (willOpen && group?.getAttribute('data-single') === 'true') {
          group.querySelectorAll('.re-expand[data-open="true"]')
            .forEach(o => o.setAttribute('data-open', 'false'));
        }
        item.setAttribute('data-open', willOpen ? 'true' : 'false');
        ev.preventDefault();
      }
      return;
    }

    // ── Image / gallery lightbox ──
    // Any content image opens the lightbox. We DON'T gate on
    // `data-click-expand="true"` because backend HTML sanitisers often
    // strip data-* attributes (the re-* classes survive, the attrs may
    // not) — so gating on it made clicks silently do nothing. Authors
    // opt OUT with data-click-expand="false". Skip linked images,
    // product-card images, and icons.
    const img = el.closest('img') as HTMLImageElement | null;
    if (!img) return;
    if (img.closest('a, .re-product, [data-click-expand="false"]')) return;

    const gallery = img.closest('.re-gallery, figure.re-embed-figure--gallery') as HTMLElement | null;
    const figure = img.closest('figure.re-embed-figure') as HTMLElement | null;
    const scope = gallery ?? figure;
    const imgs = scope
      ? Array.from(scope.querySelectorAll<HTMLImageElement>('img'))
      : [img];
    if (!imgs.length) return;
    ev.preventDefault();

    const allowDownload = (figure?.getAttribute('data-allow-download') === 'true')
      || !!img.closest('[data-allow-download="true"]');
    const items: LightboxItem[] = imgs.map(i => ({
      src: i.getAttribute('src') || i.currentSrc || '',
      alt: i.alt || '',
      download: allowDownload,
    }));
    this.lb.set({ items, index: Math.max(0, imgs.indexOf(img)) });
    this.lockScroll(true);
  }

  step(ev: Event, delta: number): void {
    ev.stopPropagation();
    const box = this.lb();
    if (!box) return;
    const n = box.items.length;
    this.slideDir.set(delta >= 0 ? 1 : -1);
    this.lb.set({ ...box, index: (box.index + delta + n) % n });
  }

  closeLb(): void {
    this.lb.set(null);
    this.lockScroll(false);
  }

  /** Toggle browser fullscreen on the lightbox surface. */
  toggleFs(ev: Event): void {
    ev.stopPropagation();
    if (!this.isBrowser) return;
    const d = this.doc as Document & { fullscreenElement?: Element | null; exitFullscreen?: () => void };
    if (d.fullscreenElement) { d.exitFullscreen?.(); return; }
    const el = this.doc.querySelector('.lb') as (HTMLElement & { requestFullscreen?: () => void }) | null;
    el?.requestFullscreen?.();
  }

  /** Right-click on the open lightbox image: block "save image" unless
   *  the author allowed downloads for it. */
  onImgMenu(ev: MouseEvent, allowed: boolean): void {
    if (!allowed) ev.preventDefault();
  }

  /** Right-click on a content image: block saving unless its figure is
   *  flagged data-allow-download="true". */
  onContentMenu(ev: MouseEvent): void {
    const img = (ev.target as HTMLElement | null)?.closest('img');
    if (!img) return;
    const figure = img.closest('figure.re-embed-figure');
    // Only the editor's media figures carry the download setting; block
    // saving on those unless it's explicitly allowed. Leave other images
    // (logos, inline icons) alone.
    if (figure && figure.getAttribute('data-allow-download') !== 'true') ev.preventDefault();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(ev: KeyboardEvent): void {
    if (!this.lb()) return;
    if (ev.key === 'Escape') this.closeLb();
    else if (ev.key === 'ArrowRight') this.step(ev, 1);
    else if (ev.key === 'ArrowLeft') this.step(ev, -1);
  }

  private lockScroll(on: boolean): void {
    if (!this.isBrowser || !this.doc?.body) return;
    this.doc.body.style.overflow = on ? 'hidden' : '';
  }

  ngOnDestroy(): void {
    this.observers.forEach(o => o.disconnect());
    this.observers = [];
    this.timers.forEach(t => clearInterval(t));
    this.timers = [];
  }
}
