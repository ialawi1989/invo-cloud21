import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { LookupItem } from '../../services/promotions-lookups.service';

/** A wrap of checkboxes (branches / services) that edits a list of selected ids. */
@Component({
  selector: 'app-check-chips',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './check-chips.component.html',
  styleUrl: './check-chips.component.scss',
})
export class CheckChipsComponent {
  items = input<LookupItem[]>([]);
  selected = input<string[]>([]);
  selectedChange = output<string[]>();

  toggle(id: string, on: boolean): void {
    const cur = this.selected() ?? [];
    this.selectedChange.emit(on ? [...cur.filter(x => x !== id), id] : cur.filter(x => x !== id));
  }
}
