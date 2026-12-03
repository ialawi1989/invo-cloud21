import {
  Injectable, inject, Injector, Type, ComponentRef, StaticProvider,
} from '@angular/core';
import { Router } from '@angular/router';
import { Overlay, OverlayRef, OverlayConfig } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ModalContainerComponent } from '../modal-container/modal-container.component';
import { DrawerContainerComponent } from '../drawer-container/drawer-container.component';
import { MODAL_DATA, MODAL_REF } from '../utils/modal.tokens';

export interface ModalConfig<D = any> {
  data?:            D;
  size?:            'sm' | 'md' | 'lg' | 'xl' | 'fullscreen';
  closeable?:       boolean;
  closeOnBackdrop?: boolean;
  panelClass?:      string | string[];
  /** Open as a side drawer instead of a centered modal */
  drawer?:          boolean;
  /** Drawer width, default 340px */
  drawerWidth?:     string;
  /** Allow the user to resize the drawer. Only has effect when `drawer: true`.
   *  Master toggle for both axes — can be overridden per axis via
   *  `drawerResizableWidth` (desktop) and `drawerResizableHeight` (mobile). */
  drawerResizable?: boolean;
  /** Desktop-only resize override. Defaults to `drawerResizable`. */
  drawerResizableWidth?:  boolean;
  /** Mobile-only resize override. Defaults to `drawerResizable`. */
  drawerResizableHeight?: boolean;
  /** Minimum drawer width while resizing, in px (default 280). */
  drawerMinWidth?:  number;
  /** Maximum drawer width while resizing, in px (default: min(viewport - 40, 1200)). */
  drawerMaxWidth?:  number;
  /** Extra providers to inject into the modal component */
  providers?:       StaticProvider[];
  /**
   * Whether this modal participates in the back-button history sentinel
   * (default `true`). Set to `false` when the modal is opened from inside an
   * active router navigation (e.g. a CanDeactivate guard) — the navigation
   * already manages history, and pushing/popping a sentinel from underneath
   * it makes the user have to confirm and click navigate twice.
   */
  manageHistory?:   boolean;
}

export class ModalRef<R = any> {
  private _result: R | undefined;
  private _closing = false;

  constructor(private overlayRef: OverlayRef) {}

  close(result?: R): void {
    this._result = result;
    this._animateOut();
  }

  /** Set the result without closing — useful in ngOnDestroy to pass data back when dismissed via backdrop. */
  setResult(result: R): void {
    this._result = result;
  }

  dismiss(): void {
    this._animateOut();
  }

  get result(): R | undefined { return this._result; }

  afterClosed(): Promise<R | undefined> {
    return new Promise(resolve => {
      this.overlayRef.detachments().subscribe(() => resolve(this._result));
    });
  }

  /**
   * Plays the `modal-out` CSS animation on the overlay pane, then disposes.
   * If the pane can't be found or the animation doesn't fire within 300ms,
   * it falls back to an instant dispose.
   */
  private _animateOut(): void {
    if (this._closing) return;
    this._closing = true;

    const pane = this.overlayRef.overlayElement;
    if (!pane) {
      this.overlayRef.dispose();
      return;
    }

    // Add the closing class that triggers the CSS exit animation. The pane
    // is on its way out, so stop it swallowing clicks meant for the page
    // underneath during those ~240ms.
    pane.classList.add('modal-closing');
    pane.style.pointerEvents = 'none';

    // Also fade the backdrop.
    const backdrop = this.overlayRef.backdropElement;
    if (backdrop) {
      backdrop.style.transition = 'opacity 0.2s ease';
      backdrop.style.opacity = '0';
    }

    // Wait for the animation to end, then dispose.
    let done = false;
    const onDone = () => {
      if (done) return;                 // fallback + animationend can race
      done = true;
      pane.removeEventListener('animationend', onAnimEnd as EventListener);
      clearTimeout(fallback);
      this.overlayRef.dispose();
    };

    // `animationend` bubbles: any animated descendant (a spinner, a chip
    // pop, a panel that animates as it unmounts) would otherwise dispose
    // the overlay mid-slide, so only the pane's own animation counts.
    const onAnimEnd = (event: AnimationEvent) => {
      if (event.target !== pane) return;
      onDone();
    };
    pane.addEventListener('animationend', onAnimEnd as EventListener);

    // Fallback in case animationend doesn't fire (detached element, etc.).
    // Comfortably past the longest exit animation (drawer: 240ms).
    const fallback = setTimeout(onDone, 400);
  }
}

@Injectable({ providedIn: 'root' })
export class ModalService {
  private overlay  = inject(Overlay);
  private injector = inject(Injector);

  /**
   * All currently-open modals. Tracked so the browser back button can close
   * them all at once instead of navigating back through the app.
   */
  private openModals: ModalRef<any>[] = [];
  /**
   * Whether we've already pushed a sentinel history entry for the current
   * "modal session". We only push once per session (on the first open) so a
   * single browser-back press pops all stacked modals together.
   */
  private historyPushed = false;
  /**
   * Whether we're currently dismissing modals because the user pressed back.
   * Prevents the normal close path from pushing/popping history again.
   */
  private dismissingFromPopstate = false;

  /**
   * Handle for the deferred `history.back()` scheduled when the last modal
   * closes. Tracked so that opening a new modal during the deferral can
   * cancel the pop — otherwise the modal-to-modal handoff (e.g. drawer →
   * edit modal) triggers a popstate that dismisses the just-opened modal.
   */
  /** Page scroll when the first modal of a stack opened (measured before the overlay's scroll-block alters it). */
  private scrollAtOpen: { x: number; y: number } | null = null;
  /** Put the page back where it was when the stack opened: the scroll-block strategy and the router's scroll-to-top both move it on close. */
  private restoreScroll(): void {
    const at = this.scrollAtOpen;
    if (!at) return;
    const apply = () => { if (this.openModals.length === 0 && (window.scrollX !== at.x || window.scrollY !== at.y)) window.scrollTo(at.x, at.y); };
    requestAnimationFrame(() => requestAnimationFrame(apply));
    setTimeout(apply, 120);
    setTimeout(() => { if (this.openModals.length === 0) this.scrollAtOpen = null; }, 400);
  }
  /**
   * Resolves once the page scroll that closing the last modal restores (see {@link restoreScroll}) has been applied. A caller that
   * scrolls the page right after `afterClosed()` (e.g. to reveal what the dialog just added) must wait for this, or the restore
   * puts the page back where it was when the dialog opened and undoes the scroll.
   */
  scrollRestored(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 420));
  }
  private pendingHistoryBack: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Single global listener — on back, dismiss every open modal.
    window.addEventListener('popstate', () => {
      if (this.openModals.length === 0) return;
      // If a deferred history.back() was queued, the user beat us to it —
      // drop our handle so we don't double-pop.
      if (this.pendingHistoryBack != null) {
        clearTimeout(this.pendingHistoryBack);
        this.pendingHistoryBack = null;
      }
      this.dismissingFromPopstate = true;
      // Snapshot so dismissals mutating the array during iteration are safe.
      const snapshot = [...this.openModals];
      this.openModals = [];
      this.historyPushed = false;
      snapshot.forEach(m => m.dismiss());
      this.dismissingFromPopstate = false;
    });
  }

  open<C, D = any, R = any>(
    component: Type<C>,
    config: ModalConfig<D> = {},
  ): ModalRef<R> {
    const {
      size            = 'md',
      closeable       = true,
      closeOnBackdrop = true,
      data,
      panelClass,
      drawer          = false,
      drawerWidth     = '340px',
      drawerResizable = false,
      drawerResizableWidth,
      drawerResizableHeight,
      drawerMinWidth,
      drawerMaxWidth,
      manageHistory   = true,
    } = config;

    const isRtl = document.documentElement.dir === 'rtl' ||
                  document.body.dir === 'rtl';

    if (this.openModals.length === 0 && this.pendingHistoryBack == null) {
      this.scrollAtOpen = { x: window.scrollX, y: window.scrollY };
    }

    const overlayRef = this.overlay.create(
      drawer
        ? this.buildDrawerConfig(drawerWidth, isRtl, panelClass)
        : this.buildModalConfig(size, panelClass)
    );

    const modalRef = new ModalRef<R>(overlayRef);

    // Modal-to-modal handoff: if a previous modal just closed and scheduled
    // a `history.back()` to pop its sentinel, cancel that pop. The sentinel
    // is still in history; the new modal can reuse it instead of pushing
    // a redundant one (which would also fire when the deferred back runs
    // and dismiss us immediately).
    if (this.pendingHistoryBack != null) {
      clearTimeout(this.pendingHistoryBack);
      this.pendingHistoryBack = null;
      if (history.state && history.state.invoModal) {
        this.historyPushed = true;
      }
    }

    // Track for back-button handling. Push a single sentinel history entry
    // on the first modal open — subsequent opens don't push again, so one
    // back press closes the entire stack.
    //
    // `manageHistory: false` opts out entirely: the modal still tracks itself
    // in `openModals` (so the popstate listener can dismiss it on back), but
    // it neither pushes nor consumes the sentinel. Use this when the modal
    // opens inside an active router navigation (CanDeactivate guard) — the
    // navigation already owns history, and a competing push/pop here makes
    // the user click navigate + confirm twice.
    this.openModals.push(modalRef);
    if (manageHistory && !this.historyPushed) {
      history.pushState({ invoModal: true }, '');
      this.historyPushed = true;
    }

    overlayRef.detachments().subscribe(() => {
      const idx = this.openModals.indexOf(modalRef);
      if (idx >= 0) this.openModals.splice(idx, 1);
      if (this.openModals.length === 0) this.restoreScroll();
      if (manageHistory && this.openModals.length === 0 && this.historyPushed && !this.dismissingFromPopstate) {
        this.historyPushed = false;
        // IMPORTANT: defer to a macrotask.
        //
        // Subscriptions to `detachments()` fire in subscription order, so
        // this cleanup runs BEFORE the consumer's `afterClosed().then(...)`
        // handler. If that handler calls `router.navigate(...)` (e.g. the
        // filter modal's Apply path calls `applyFilters` → `syncStateToUrl`),
        // the router hasn't pushed its new history entry yet — so a sync
        // `history.back()` here would rewind to the sentinel before the
        // new URL ever lands, and Angular Router's popstate listener would
        // then navigate back to the original URL. That's the "address bar
        // flashes and reverts" bug.
        //
        // By deferring with setTimeout(0) we let the afterClosed handler run
        // and the router complete its pushState. Then we re-check whether
        // the top of the history stack is still our sentinel — if yes,
        // nothing else navigated and it's safe to consume it; if no, an
        // app-initiated navigation pushed a new entry and we leave history
        // alone.
        const attempt = (tries: number) => { this.pendingHistoryBack = setTimeout(() => {
          this.pendingHistoryBack = null;
          // A navigation started by the closing modal's caller (e.g. "save, then go to the list") may still be
          // running its async guards, so the router hasn't pushed its entry yet — popping now would cancel it.
          if (tries < 40 && this.injector.get(Router).getCurrentNavigation()) { attempt(tries + 1); return; }
          // Belt-and-braces: a new modal may have opened during the
          // deferral. If so, leave the sentinel in place — the new modal
          // owns it now (we already prevented the duplicate push above).
          if (this.openModals.length > 0) return;
          if (history.state && history.state.invoModal) {
            // `history.back()` triggers a popstate which Angular's
            // router treats as a navigation. With our global
            // `scrollPositionRestoration: 'top'`, that scrolls the
            // page to the top — visually a "jump to top" the moment
            // a drawer is dismissed by backdrop click. Since the
            // pop just consumes our own sentinel (same URL, no real
            // nav), preserve the user's scroll: snapshot before the
            // pop and rewind any scroll-to-top the router applies
            // afterwards. Two RAFs cover both the synchronous popstate
            // handler and the router's async scroll step.
            history.back();
            this.restoreScroll();
          }
        }, tries === 0 ? 0 : 50); };
        attempt(0);
      }
    });

    if (closeOnBackdrop) {
      overlayRef.backdropClick().subscribe(() => modalRef.dismiss());
    } else {
      // Backdrop click is blocked — instead of silently ignoring it, give the
      // modal a brief zoom pulse (ngb-modal style) so the user sees the click
      // registered but the dialog won't close that way.
      //
      // Played via the Web Animations API rather than toggling a CSS class:
      // toggling would change the panel's `animation` property and re-trigger
      // the entrance keyframes (which start at opacity:0), causing a one-frame
      // "black" blink of the backdrop. A one-off `.animate()` leaves the CSS
      // animation untouched and cleans itself up.
      let pulse: Animation | null = null;
      overlayRef.backdropClick().subscribe(() => {
        const panel = overlayRef.overlayElement?.querySelector('.modal-panel') as HTMLElement | null;
        if (!panel) return;
        pulse?.cancel(); // restart cleanly on rapid repeated clicks
        pulse = panel.animate(
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.02)' },
            { transform: 'scale(1)' },
          ],
          { duration: 240, easing: 'ease-out' },
        );
      });
    }
    overlayRef.keydownEvents().subscribe(e => {
      if (e.key === 'Escape' && closeable) modalRef.dismiss();
    });

    const contentInjector = Injector.create({
      parent: this.injector,
      providers: [
        { provide: MODAL_REF,  useValue: modalRef },
        { provide: MODAL_DATA, useValue: data ?? null },
        ...(config.providers ?? []),
      ],
    });

    if (drawer) {
      const portal = new ComponentPortal(DrawerContainerComponent, null, this.injector);
      const ref: ComponentRef<DrawerContainerComponent> = overlayRef.attach(portal);
      ref.instance.closeable         = closeable;
      ref.instance.modalRef          = modalRef;
      ref.instance.contentComponent  = component as Type<any>;
      ref.instance.contentInjector   = contentInjector;
      ref.instance.isRtl             = isRtl;
      ref.instance.resizable         = drawerResizable;
      if (drawerResizableWidth  !== undefined) ref.instance.resizableWidth  = drawerResizableWidth;
      if (drawerResizableHeight !== undefined) ref.instance.resizableHeight = drawerResizableHeight;
      if (drawerMinWidth !== undefined) ref.instance.minWidth = drawerMinWidth;
      if (drawerMaxWidth !== undefined) ref.instance.maxWidth = drawerMaxWidth;
      ref.changeDetectorRef.detectChanges();
    } else {
      const portal = new ComponentPortal(ModalContainerComponent, null, this.injector);
      const ref: ComponentRef<ModalContainerComponent> = overlayRef.attach(portal);
      ref.instance.closeable         = closeable;
      ref.instance.size              = size ?? 'md';
      ref.instance.modalRef          = modalRef;
      ref.instance.contentComponent  = component as Type<any>;
      ref.instance.contentInjector   = contentInjector;
      ref.changeDetectorRef.detectChanges();
    }

    return modalRef;
  }

  // ─── Centered modal config ────────────────────────────────────────────────
  private buildModalConfig(
    size?:       ModalConfig['size'],
    panelClass?: string | string[],
  ): OverlayConfig {
    // Capped to the viewport: a fixed width wider than the window pushed the
    // dialog off-screen instead of shrinking it.
    const widthMap: Record<string, string> = {
      sm: 'min(400px, calc(100vw - 32px))',
      md: 'min(560px, calc(100vw - 32px))',
      lg: 'min(720px, calc(100vw - 32px))',
      xl: 'min(1100px, calc(100vw - 32px))',
      fullscreen: '100vw',
    };
    return new OverlayConfig({
      hasBackdrop:      true,
      backdropClass:    'invo-modal-backdrop',
      panelClass:       [
        'invo-modal-panel',
        ...(Array.isArray(panelClass) ? panelClass : panelClass ? [panelClass] : []),
      ],
      scrollStrategy:   this.overlay.scrollStrategies.block(),
      positionStrategy: this.overlay.position().global()
        .centerHorizontally().centerVertically(),
      width:    widthMap[size ?? 'md'],
      maxWidth: 'calc(100vw - 48px)',
      height:   size === 'fullscreen' ? 'calc(100vh - 48px)' : size === 'xl' ? 'min(780px, calc(100vh - 48px))' : undefined,
      maxHeight: 'calc(100vh - 48px)',
    });
  }

  // ─── Drawer (slide from right / left in RTL) config ───────────────────────
  private buildDrawerConfig(
    width:      string,
    isRtl:      boolean,
    panelClass?: string | string[],
  ): OverlayConfig {
    const isMobile = window.innerWidth <= 991;
    const position = this.overlay.position().global();

    if (isMobile) {
      // Bottom sheet on mobile
      position.bottom('0').left('0').right('0');
    } else {
      isRtl
        ? position.left('0').top('0').bottom('0')
        : position.right('0').top('0').bottom('0');
    }

    return new OverlayConfig({
      hasBackdrop:      true,
      backdropClass:    'invo-modal-backdrop',
      panelClass:       [
        'invo-drawer-panel',
        isMobile ? 'invo-drawer-panel--bottom' :
          (isRtl ? 'invo-drawer-panel--rtl' : 'invo-drawer-panel--ltr'),
        ...(Array.isArray(panelClass) ? panelClass : panelClass ? [panelClass] : []),
      ],
      scrollStrategy:   this.overlay.scrollStrategies.block(),
      positionStrategy: position,
      width:  isMobile ? '100%' : width,
      maxWidth: '100%',
      height: isMobile ? 'auto' : '100vh',
    });
  }
}
