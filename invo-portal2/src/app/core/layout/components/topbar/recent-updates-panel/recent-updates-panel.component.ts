import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { MODAL_REF } from '../../../../../shared/modal/utils/modal.tokens';
import { ModalRef } from '../../../../../shared/modal/services/modal.service';
import { environment } from '../../../../../../environments/environment';

import { ListSkeletonComponent } from '@shared/components/skeleton/list-skeleton/list-skeleton.component';
export interface RecentUpdate {
  id:          string;
  title:       string;
  description: string;
  date:        string;
  isNew?:      boolean;
  tag?:        string;
}

@Component({
  selector: 'app-recent-updates-panel',
  standalone: true,
  imports: [ListSkeletonComponent, CommonModule],
  templateUrl: './recent-updates-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './recent-updates-panel.component.scss'
})
export class RecentUpdatesPanelComponent implements OnInit {
  ref          = inject<ModalRef>(MODAL_REF);
  private http = inject(HttpClient);
  private baseUrl = environment.backendUrl;

  updates = signal<RecentUpdate[]>([]);
  loading = signal(true);

  async ngOnInit(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<any>(`${this.baseUrl}recentUpdates/getRecentUpdates`)
      );
      const list: any[] = res?.data ?? [];
      this.updates.set(list.map((u: any, i: number) => ({
        id:          u.id ?? u._id ?? String(i),
        title:       u.title   ?? u.name ?? '',
        description: u.description ?? u.desc ?? '',
        date:        u.date    ?? u.createdAt ?? u.releaseDate ?? '',
        isNew:       !!(u.isNew ?? u.new ?? (i === 0)),
        tag:         u.tag ?? null,
      })));
    } catch {
      // API not available — show empty state
    } finally {
      this.loading.set(false);
    }
  }

  formatDate(iso: string): string {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric',
      });
    } catch { return iso; }
  }
}
