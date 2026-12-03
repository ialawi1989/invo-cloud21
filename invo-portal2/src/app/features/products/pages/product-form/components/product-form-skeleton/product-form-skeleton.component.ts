import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SkeletonComponent } from '@shared/components/skeleton/skeleton.component';

/**
 * Full-form skeleton that mirrors the product-form grid (main column + side
 * column) so the page doesn't flash a half-rendered form while data loads.
 *
 * Kept dumb — no inputs, no state. The product-form shows / hides it based
 * on its own `loading` signal.
 */
@Component({
  selector: 'app-product-form-skeleton',
  standalone: true,
  imports: [CommonModule, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-form-skeleton.component.html',
  styleUrl: './product-form-skeleton.component.scss',
})
export class ProductFormSkeletonComponent {}
