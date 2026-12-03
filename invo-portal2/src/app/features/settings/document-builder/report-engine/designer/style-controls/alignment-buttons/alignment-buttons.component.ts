import { Component, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-alignment-buttons',
  templateUrl: './alignment-buttons.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./alignment-buttons.component.scss']
})
export class AlignmentButtonsComponent {
  @Input() alignment: string = 'left';
  @Output() alignmentChange = new EventEmitter<string>();

  setAlignment(value: string): void {
    this.alignment = value;
    this.alignmentChange.emit(this.alignment);
  }
}
