import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { DateFieldComponent } from '@shared/components/date-field/date-field.component';

import { AuthService } from '@core/auth/services/auth.service';
import { PrivilegeService } from '@core/auth/privileges/services/privilege.service';
import { MycurrencyPipe } from '@core/pipes/mycurrency.pipe';
import { EmptyStateComponent } from '@shared/components/empty-state/empty-state.component';

import { HrError, describeError } from '../../hr-error';
import { hrGrantFor } from '../../hr-privilege';
import { FILE_ENTITY, FileCatalog } from '../../services/employee-file.service';
import { HrFileAttachmentsComponent } from '../../components/hr-file-attachments/hr-file-attachments.component';
import { EmployeePerformanceService, EmployeeTraining } from '../../services/employee-performance.service';

/**
 * Performance > Training — the employee's trainings and certificates.
 *
 * Split out of the old combined performance page, unchanged in behaviour: same
 * service calls, same edit grant (`employeePerformanceSecurity.edit`), same
 * attachments.
 */
@Component({
  selector: 'app-employee-training',
  standalone: true,
  imports: [
    HrFileAttachmentsComponent,
    CommonModule, ReactiveFormsModule, TranslateModule,
    MycurrencyPipe, EmptyStateComponent, DateFieldComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employee-training.component.html',
  styleUrls: ['./employee-training.component.scss'],
})
export class EmployeeTrainingComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(EmployeePerformanceService);
  private readonly privileges = inject(PrivilegeService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);

  /**
   * Employee id when hosted by the Performance tab; otherwise `:id` from the
   * parent route, so the component still works on its own.
   */
  readonly employeeIdInput = input<string | null>(null, { alias: 'employeeId' });
  private readonly routeId =
    this.route.parent?.snapshot.paramMap.get('id')
    ?? this.route.snapshot.paramMap.get('id')
    ?? '0';
  get employeeId(): string { return this.employeeIdInput() ?? this.routeId; }

  readonly loading = signal(true);
  readonly busy = signal<string | null>(null);
  readonly error = signal<HrError | null>(null);

  readonly trainings = signal<EmployeeTraining[]>([]);
  readonly fileCatalog = signal<FileCatalog | null>(null);

  readonly canEditAnything = computed(() =>
    hrGrantFor(this.privileges, this.auth, 'employeePerformanceSecurity', 'edit'));
  /** Entity key for `<app-hr-file-attachments>`. */
  readonly fileEntity = FILE_ENTITY.training;
  readonly canUpload = computed(() => this.fileCatalog()?.storageConfigured === true);

  constructor() {
    effect(() => {
      this.employeeId;
      untracked(() => void this.load());
    });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [trainings, fileCatalog] = await Promise.all([
        this.service.trainings(this.employeeId),
        this.service.fileCatalog().catch(() => null),
      ]);
      this.trainings.set(trainings);
      this.fileCatalog.set(fileCatalog);
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.loading.set(false);
    }
  }

  // ─── Trainings ─────────────────────────────────────────────────────────

  readonly editingTraining = signal<string | null>(null);

  readonly trainingForm = this.fb.group({
    name: this.fb.control<string>('', Validators.required),
    provider: this.fb.control<string | null>(null),
    completionDate: this.fb.control<string | null>(null),
    expiryDate: this.fb.control<string | null>(null),
    cost: this.fb.control<number | null>(null),
    notes: this.fb.control<string | null>(null),
  });

  startAddTraining(): void {
    this.trainingForm.reset({
      name: '', provider: null, completionDate: null,
      expiryDate: null, cost: null, notes: null,
    });
    this.error.set(null);
    this.editingTraining.set('new');
  }

  startEditTraining(t: EmployeeTraining): void {
    this.trainingForm.reset({
      name: t.name,
      provider: t.provider,
      completionDate: t.completionDate,
      expiryDate: t.expiryDate,
      cost: t.cost,
      notes: t.notes,
    });
    this.error.set(null);
    this.editingTraining.set(t.id);
  }

  cancelTraining(): void { this.editingTraining.set(null); }

  async submitTraining(): Promise<void> {
    const editing = this.editingTraining();
    if (!editing) return;
    if (this.trainingForm.invalid) {
      this.trainingForm.markAllAsTouched();
      return;
    }
    this.busy.set(editing);
    this.error.set(null);
    try {
      await this.service.saveTraining({
        ...(editing === 'new' ? {} : { id: editing }),
        employeeId: this.employeeId,
        ...this.trainingForm.getRawValue(),
      });
      this.editingTraining.set(null);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  async removeTraining(t: EmployeeTraining): Promise<void> {
    this.busy.set(t.id);
    this.error.set(null);
    try {
      await this.service.removeTraining(t.id);
      await this.load();
    } catch (e) {
      this.error.set(describeError(e));
    } finally {
      this.busy.set(null);
    }
  }

  trackTraining = (_: number, t: EmployeeTraining) => t.id;
}
