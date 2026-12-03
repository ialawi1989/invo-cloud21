import { ChangeDetectionStrategy, Component, Input, OnInit, OnDestroy, AfterViewInit, signal, computed, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface Product {
  id: string;
  name: string;
  currentPrice: number;
  originalPrice: number;
  currency: string;
  saveBadge?: string;
  imageType: 'svg' | 'url';
  imageUrl?: string;
  svgType?: 'station-robot' | 'station-gold' | 'station-compact' | 'robot-only' | 'robot-simple';
}

export interface ProductSliderSettings {
  title: string;
  subtitle: string;
  theme: 'dark' | 'minimal' | 'vibrant' | 'tech' | 'warm';
  imageStyle: 'transparent' | 'gradient' | 'solid' | 'lifestyle' | 'shadow';
  showLifestyleImage: boolean;
  cardsPerView: number;
  autoPlay: boolean;
  autoPlayInterval: number;
  products: Product[];
}

@Component({
  selector: 'app-product-slider',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true,
  imports: [CommonModule],
  templateUrl: './product-slider.component.html',
  styleUrl: './product-slider.component.css'
})
export class ProductSliderComponent implements OnInit, OnDestroy, AfterViewInit {
  @Input() settings!: ProductSliderSettings;
  @ViewChild('widgetContainer') widgetContainer!: ElementRef;
  @ViewChild('sliderContainer') sliderContainer!: ElementRef;

  currentSlide = signal(0);
  containerWidth = signal(800);
  gap = 12;
  private autoPlayInterval: any;
  private resizeObserver: ResizeObserver | null = null;

  cardsPerView = computed(() => {
    const width = this.containerWidth();
    if (width <= 400) return 1;
    if (width <= 600) return 2;
    if (width <= 900) return Math.min(this.settings.cardsPerView || 3, 2);
    return Math.min(this.settings.cardsPerView || 3, 3);
  });

  cardWidth = computed(() => {
    const padding = this.containerWidth() <= 500 ? 28 : this.containerWidth() <= 900 ? 40 : 48;
    const sliderWidth = this.containerWidth() - padding;
    const totalGaps = (this.cardsPerView() - 1) * this.gap;
    return Math.floor((sliderWidth - totalGaps) / this.cardsPerView());
  });

  maxSlide = computed(() => Math.max(0, Math.ceil(this.settings.products.length / this.cardsPerView()) - 1));
  dotsArray = computed(() => Array(this.maxSlide() + 1).fill(0));
  translateX = computed(() => this.currentSlide() * this.cardsPerView() * (this.cardWidth() + this.gap));

  ngOnInit(): void {
    if (this.settings.autoPlay) this.startAutoPlay();
  }

  ngAfterViewInit(): void {
    this.setupResizeObserver();
    setTimeout(() => this.updateContainerWidth(), 50);
  }

  ngOnDestroy(): void {
    this.stopAutoPlay();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
  }

  private setupResizeObserver(): void {
    if (typeof ResizeObserver !== 'undefined' && this.widgetContainer) {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const newWidth = entry.contentRect.width;
          if (Math.abs(newWidth - this.containerWidth()) > 5) {
            this.containerWidth.set(newWidth);
            if (this.currentSlide() > this.maxSlide()) {
              this.currentSlide.set(Math.max(0, this.maxSlide()));
            }
          }
        }
      });
      this.resizeObserver.observe(this.widgetContainer.nativeElement);
    }
  }

  private updateContainerWidth(): void {
    if (this.widgetContainer) {
      this.containerWidth.set(this.widgetContainer.nativeElement.offsetWidth);
    }
  }

  goToSlide(index: number): void { 
    this.currentSlide.set(Math.max(0, Math.min(index, this.maxSlide()))); 
  }
  
  nextSlide(): void { 
    if (this.currentSlide() < this.maxSlide()) this.currentSlide.update(v => v + 1); 
  }
  
  prevSlide(): void { 
    if (this.currentSlide() > 0) this.currentSlide.update(v => v - 1); 
  }

  private startAutoPlay(): void {
    this.autoPlayInterval = setInterval(() => {
      this.currentSlide() >= this.maxSlide() ? this.currentSlide.set(0) : this.nextSlide();
    }, this.settings.autoPlayInterval);
  }

  private stopAutoPlay(): void { 
    if (this.autoPlayInterval) clearInterval(this.autoPlayInterval); 
  }
}
