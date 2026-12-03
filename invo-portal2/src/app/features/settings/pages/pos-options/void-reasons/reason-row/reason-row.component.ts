import { DragIconComponent } from '@shared/components/drag-icon/drag-icon.component';
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { TranslateModule } from '@ngx-translate/core';

import { VoidReasonError, VoidReasonItem, reasonValidator } from '../utils/void-reason.validators';

/**
 * One void reason as a list row: drag handle, text, edit and delete. Clicking the text (or the pencil) turns it into an input:
 * Enter saves, Escape cancels, blur saves when valid (an invalid value on blur is dropped, back to the old text).
 *
 * Presentational: it never touches the data, it only emits. Use as `<li app-reason-row cdkDrag ...>`; the drag handle finds the
 * `cdkDrag` of that host through DI, so reordering by mouse works with the parent's `cdkDropList`.
 * Keyboard reordering: focus the handle, then Alt + Arrow Up / Arrow Down emits `move`.
 */
@Component({
  selector: 'li[app-reason-row]',
  standalone: true,
  imports: [DragIconComponent, ReactiveFormsModule, TranslateModule, CdkDragHandle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'listitem', class: 'rr', '[class.rr--editing]': 'editing()', '[attr.data-id]': 'item().id' },
  templateUrl: './reason-row.component.html',
  styleUrl: './reason-row.component.scss',
})
export class ReasonRowComponent {
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);

  item = input.required<VoidReasonItem>();
  editing = input(false);
  /** The other reasons (not this one): a new text may not repeat any of them. */
  taken = input<readonly string[]>([]);

  startEdit = output<void>();
  /** The new text, already trimmed and valid. */
  save = output<string>();
  cancel = output<void>();
  remove = output<void>();
  /** -1 = up, +1 = down (Alt + Arrow on the handle). */
  move = output<-1 | 1>();

  private field = viewChild<ElementRef<HTMLInputElement>>('field');
  private finished = false;

  control = new FormControl('', { nonNullable: true, validators: [reasonValidator(() => this.taken())] });

  /** The first validation error of the input (`required` / `duplicate` / `maxlength`), for the message under it. */
  errorKey = signal<VoidReasonError | null>(null);

  constructor() {
    effect(() => {
      if (!this.editing()) return;
      untracked(() => {
        this.finished = false;
        this.control.setValue(this.item().label);
        this.control.markAsPristine();
        this.control.updateValueAndValidity();
        // The input exists only after this pass renders: focus it (and select the text) then.
        afterNextRender(() => { const el = this.field()?.nativeElement; el?.focus(); el?.select(); }, { injector: this.injector });
      });
    });
    // Leaving the page while an input is focused fires a blur on the way out: by then the outputs are gone, so emit nothing.
    this.destroyRef.onDestroy(() => (this.finished = true));
    // A control's errors are not a signal: mirror them whenever its status changes.
    this.control.statusChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const e = this.control.errors;
      this.errorKey.set(e ? (Object.keys(e)[0] as VoidReasonError) : null);
    });
  }

  commit(): void {
    if (this.finished) return;
    if (this.control.invalid) return;                       // stay in edit mode; the error is shown under the field
    this.finished = true;
    const value = this.control.value.trim();
    if (value === this.item().label) this.cancel.emit(); else this.save.emit(value);
  }

  abort(): void {
    if (this.finished) return;
    this.finished = true;
    this.cancel.emit();
  }

  onBlur(): void {
    if (this.finished) return;
    if (this.control.valid) this.commit(); else this.abort();
  }

  onHandleKey(e: KeyboardEvent): void {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    this.move.emit(e.key === 'ArrowUp' ? -1 : 1);
  }
}
