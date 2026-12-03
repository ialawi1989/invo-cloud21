import { Component, inject, HostListener, ElementRef, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LanguageService } from '../language.service';

@Component({
  selector: 'app-language-switcher',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './language-switcher.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './language-switcher.component.scss'
})
export class LanguageSwitcherComponent {
  langService = inject(LanguageService);
  private elRef = inject(ElementRef);

  isOpen = false;

  currentLabel() {
    const lang = this.langService.available.find(
      l => l.code === this.langService.current()
    );
    return lang?.nativeLabel ?? 'EN';
  }

  toggleOpen(e: MouseEvent): void {
    e.stopPropagation();
    this.isOpen = !this.isOpen;
  }

  select(code: string): void {
    this.langService.use(code);
    this.isOpen = false;
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent): void {
    if (!this.elRef.nativeElement.contains(e.target as Node)) {
      this.isOpen = false;
    }
  }
}
