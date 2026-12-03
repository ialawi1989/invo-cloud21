import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { ResolvedPage } from '../../../../core/page-types/models/page-type.types';
import { ShopperAuthService } from '../../../blog/services/shopper-auth.service';
import { BookingApiService, BookingBranch } from '../../services/booking.api';

/**
 * Booking — the `booking` page type.
 *
 * Covers table reservations. The legacy storefront had `table-reservation` and
 * `appointments` as two pages with identical settings; they are one type here,
 * distinguished by the page's `booking_kind` setting rather than by two routes
 * and two components.
 *
 * Appointments are deliberately NOT wired to this form. That flow holds slots,
 * resolves an employee and renews holds while the customer decides — a
 * name/date/guests form cannot stand in for it, and pretending otherwise would
 * take a booking the backend never made.
 */
@Component({
  selector: 'app-booking-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './booking.page.html',
  styleUrl: './booking.page.css',
})
export class BookingPage {
  private api  = inject(BookingApiService);
  private auth = inject(ShopperAuthService);

  page = input.required<ResolvedPage>();

  branches  = signal<BookingBranch[]>([]);
  saving    = signal<boolean>(false);
  done      = signal<boolean>(false);
  reference = signal<string>('');
  error     = signal<string>('');

  readonly today = new Date().toISOString().slice(0, 10);

  branchId = '';
  date     = this.today;
  time     = '';
  guests   = 2;
  name     = '';
  phone    = '';
  note     = '';

  /** `table` (default) or `appointment`, from the page's settings. */
  kind = computed<string>(() => String(this.page().settings['booking_kind'] ?? 'table'));

  canSubmit = computed<boolean>(() => true);

  constructor() {
    queueMicrotask(() => void this.init());
  }

  private async init(): Promise<void> {
    const list = await this.api.branches();
    this.branches.set(list);
    if (!this.branchId && list.length) this.branchId = list[0].id;

    // Prefill from the signed-in shopper — a customer who is already known
    // shouldn't retype their own name.
    const who = this.auth.current();
    if (who) {
      this.name  = this.name  || who.name  || '';
      this.phone = this.phone || (who as any).mobile || '';
    }
  }

  async submit(): Promise<void> {
    this.error.set('');
    if (!this.name.trim() || !this.phone.trim() || !this.date || !this.time) {
      this.error.set('Please fill in the date, time, name and phone.');
      return;
    }

    this.saving.set(true);
    try {
      const res = await this.api.reserve({
        branchId: this.branchId,
        name:     this.name.trim(),
        phone:    this.phone.trim(),
        guests:   Number(this.guests) || 1,
        date:     this.date,
        time:     this.time,
        note:     this.note.trim(),
      });

      if (res.ok) {
        this.reference.set(res.ref ?? '');
        this.done.set(true);
      } else {
        this.error.set(res.msg || 'That booking could not be made. Please try another time.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  again(): void {
    this.done.set(false);
    this.reference.set('');
    this.time = '';
    this.note = '';
  }
}
