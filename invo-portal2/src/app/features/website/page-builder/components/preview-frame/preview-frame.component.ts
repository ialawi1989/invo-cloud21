import { Component, Input, ViewChild, ElementRef, AfterViewInit, OnChanges, SimpleChanges, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { CustomizerService } from '../../services/customizer.service';
import { DeviceType, DEVICE_WIDTHS } from '../../models/settings.model';
import { StorefrontUrlService } from '@core/auth/services/storefront-url.service';

@Component({
  selector: 'app-preview-frame',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './preview-frame.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './preview-frame.component.scss'
})
export class PreviewFrameComponent implements OnInit, AfterViewInit, OnChanges {
  @ViewChild('previewFrame') previewFrame!: ElementRef<HTMLIFrameElement>;
  @Input() device: DeviceType = 'desktop';
  /** Slug of the page being edited, so the iframe opens THAT page rather than
   *  the storefront home. */
  @Input() pageSlug = '';

  previewUrl = '';
  safePreviewUrl!: SafeResourceUrl;
  isLoaded = false;
  
  constructor(
    private customizer: CustomizerService,
    private sanitizer: DomSanitizer,
    private storefront: StorefrontUrlService,
  ) {}

  ngOnInit(): void {
    // Through StorefrontUrlService so local / LAN / dev / prod and custom
    // domains all resolve — and so the local preview carries ?tenant=<slug>,
    // without which the storefront can't tell which company to load.
    const base = this.storefront.pageUrl(this.pageSlug ? `/${this.pageSlug}` : '');
    this.previewUrl = base;
    const url = base + (base.includes('?') ? '&' : '?') + 'customize=true';
    this.safePreviewUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }
  
  ngAfterViewInit(): void {
    setTimeout(() => {
      if (this.previewFrame?.nativeElement) {
        this.customizer.registerIframe(this.previewFrame.nativeElement);
      }
    }, 100);
  }
  
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['device'] && this.previewFrame?.nativeElement) {
      // Trigger resize event in iframe if needed
    }
  }
  
  onIframeLoad(): void {
    this.isLoaded = true;
    if (this.previewFrame?.nativeElement) {
      this.customizer.registerIframe(this.previewFrame.nativeElement);
    }
  }
  
  refreshPreview(): void {
    this.isLoaded = false;
    this.safePreviewUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
      this.previewUrl + '?customize=true&t=' + Date.now()
    );
  }
  
  getPreviewWidth(): string {
    const width = DEVICE_WIDTHS[this.device];
    if (width === 100) {
      return '100%';
    }
    return `${width}px`;
  }
}
