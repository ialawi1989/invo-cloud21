import {
  Component, OnInit, AfterViewInit, OnDestroy,
  ViewChild, ElementRef, inject, ChangeDetectorRef,
  ChangeDetectionStrategy
} from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LanguageService } from '../../../../core/i18n/language.service';
import { AuthService } from '../../../../core/auth/services/auth.service';
import { MODAL_DATA, MODAL_REF } from '../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../shared/modal/services/modal.service';
import { marked } from 'marked';

export interface TermsData {
  version:      string;
  title:        string;
  content_md:   string;
  published_at: string;
}

export interface TermsModalData {
  pendingLoginToken: string;
  terms: TermsData | null;
}

export interface TermsResult {
  accepted: boolean;
  data?: any;
}

@Component({
  selector: 'app-terms-and-conditions',
  standalone: true,
  imports: [CommonModule, DatePipe, TranslateModule],
  templateUrl: './terms-and-conditions.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './terms-and-conditions.component.scss'
})
export class TermsAndConditionsComponent implements OnInit, AfterViewInit, OnDestroy {
  private auth = inject(AuthService);
  private cdr  = inject(ChangeDetectorRef);
  private lang = inject(LanguageService);

  data = inject<TermsModalData>(MODAL_DATA);
  ref  = inject<ModalRef<TermsResult>>(MODAL_REF);

  @ViewChild('scrollContainer') scrollContainer!: ElementRef<HTMLDivElement>;

  renderedContent     = '';
  hasScrolledToBottom = false;
  isAccepting         = false;
  error               = '';

  private resizeObserver?: ResizeObserver;

  ngOnInit(): void {
    if (this.data.terms?.content_md) {
      try {
        this.renderedContent = marked.parse(this.data.terms.content_md, { breaks: true }) as string;
      } catch {
        this.renderedContent = this.data.terms.content_md;
      }
    }
  }

  ngAfterViewInit(): void {
    const el = this.scrollContainer?.nativeElement;
    if (el) {
      // Use ResizeObserver to detect when container gets its final size
      this.resizeObserver = new ResizeObserver(() => this.checkScroll());
      this.resizeObserver.observe(el);
    }
    setTimeout(() => this.checkScroll(), 300);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  onScroll(): void { this.checkScroll(); }

  private checkScroll(): void {
    const el = this.scrollContainer?.nativeElement;
    if (!el || !el.clientHeight) return;
    // Auto-unlock if content doesn't overflow (no scroll needed)
    // or user has scrolled close enough to the bottom
    if (el.scrollHeight <= el.clientHeight || el.scrollHeight - el.scrollTop - el.clientHeight <= 40) {
      if (!this.hasScrolledToBottom) {
        this.hasScrolledToBottom = true;
        this.cdr.detectChanges();
      }
    }
  }

  async onAccept(): Promise<void> {
    if (!this.hasScrolledToBottom || this.isAccepting) return;
    this.isAccepting = true;
    this.error = '';
    try {
      const res = await this.auth.acceptTermsAndConditions(this.data.pendingLoginToken);
      if (res?.success) {
        this.ref.close({ accepted: true, data: res.data });
      } else {
        this.error = res?.msg || this.lang.instant('AUTH.TERMS.ACCEPT_FAILED');
      }
    } catch (err: any) {
      this.error = err?.error?.msg || this.lang.instant('AUTH.ERRORS.GENERAL_ERROR');
    } finally {
      this.isAccepting = false;
      this.cdr.markForCheck();
    }
  }

  onDecline(): void {
    this.ref.close({ accepted: false });
  }
}
