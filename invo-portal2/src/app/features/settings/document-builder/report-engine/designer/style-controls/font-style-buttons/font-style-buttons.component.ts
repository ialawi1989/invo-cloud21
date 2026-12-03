import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-font-style-buttons',
  templateUrl: './font-style-buttons.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./font-style-buttons.component.scss']
})
export class FontStyleButtonsComponent {
  @Input() bold: boolean = false;
  @Input() italic: boolean = false;
  @Input() underline: boolean = false;

  @Output() boldChange = new EventEmitter<boolean>();
  @Output() italicChange = new EventEmitter<boolean>();
  @Output() underlineChange = new EventEmitter<boolean>();

  toggleBold(): void {
    this.bold = !this.bold;
    this.boldChange.emit(this.bold);
  }

  toggleItalic(): void {
    this.italic = !this.italic;
    this.italicChange.emit(this.italic);
  }

  toggleUnderline(): void {
    this.underline = !this.underline;
    this.underlineChange.emit(this.underline);
  }
}
