import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PageComponent, COMPONENT_LIBRARY } from '../../models/settings.model';

@Component({
  selector: 'app-dynamic-component',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dynamic-component.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './dynamic-component.component.scss'
})
export class DynamicComponentComponent {
  @Input() component!: PageComponent;
  
  defaultCategories = [
    { name: 'Electronics', image: 'https://images.unsplash.com/photo-1498049794561-7780e7231661?w=400&h=300&fit=crop' },
    { name: 'Clothing', image: 'https://images.unsplash.com/photo-1445205170230-053b83016050?w=400&h=300&fit=crop' },
    { name: 'Home & Garden', image: 'https://images.unsplash.com/photo-1556909114-f6e7ad7d3136?w=400&h=300&fit=crop' },
    { name: 'Sports', image: 'https://images.unsplash.com/photo-1461896836934-bc79c69c7b69?w=400&h=300&fit=crop' }
  ];

  getProductArray(count: number): number[] {
    return Array.from({ length: count }, (_, i) => i + 1);
  }
  
  getComponentName(type: string): string {
    const lib = COMPONENT_LIBRARY.find(c => c.type === type);
    return lib?.name || type;
  }
}
