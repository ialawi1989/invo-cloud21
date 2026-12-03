import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { Company } from '../models/auth.models';
import { FeatureService } from './feature.service';
import { getItemSync, setItemSync, removeItem } from '../../../features/login/utils/storage.util';

@Injectable({ providedIn: 'root' })
export class CompanyService {
  private http           = inject(HttpClient);
  private featureService = inject(FeatureService);
  private readonly baseUrl = environment.backendUrl;

  private currentCompany$  = signal<Company | null>(this.getStoredCompany());
  private companies$       = signal<Company[]>([]);
  private settings$        = signal<any | null>(this.getStoredSettings());

  readonly currentCompany      = this.currentCompany$.asReadonly();
  readonly companies           = this.companies$.asReadonly();
  readonly settings            = this.settings$.asReadonly();
  readonly currentCompanyName  = computed(() => this.currentCompany$()?.name ?? '');

  /** Synchronous mirror of `settings()` for plain model classes (money maths, rounding) that can't inject. */
  static companySettings: any = null;

  constructor() {
    CompanyService.companySettings = this.settings$();
    effect(() => { CompanyService.companySettings = this.settings$(); });
  }

  // ─── Storage ────────────────────────────────────────────────────────────────

  private getStoredCompany(): Company | null {
    try {
      const s = getItemSync<string>('company', true);
      return s ? JSON.parse(s) : null;
    } catch { return null; }
  }

  private getStoredSettings(): any | null {
    try {
      const s = getItemSync<string>('company_settings', true);
      if (!s) return null;
      const parsed = JSON.parse(s);
      // Rehydrate features from stored settings on app boot
      if (parsed?.features?.length) {
        this.featureService.setFeatures(parsed.features);
      }
      return parsed;
    } catch { return null; }
  }

  setCurrentCompany(company: Company): void {
    setItemSync('company', JSON.stringify(company), true);
    this.currentCompany$.set(company);
  }

  clearCompany(): void {
    removeItem('company');
    removeItem('company_settings');
    this.currentCompany$.set(null);
    this.companies$.set([]);
    this.settings$.set(null);
    this.featureService.clearFeatures();
  }

  // ─── Load company settings (getCompanySetting) ───────────────────────────
  // Returns full company data including features[], settings, etc.
  // Called after login and after company switch.

  async loadSettings(force = false): Promise<any | null> {
    // Return cached unless forced
    const cached = this.settings$();
    if (cached && !force) return cached;

    try {
      // When `force=true` we MUST bypass the browser's HTTP cache;
      // a stale 304 response body would re-hydrate the signal with
      // out-of-date values (e.g. the user just saved a tax id but
      // the cached body still has it as `null`). The cache-busting
      // query param + no-cache headers together guarantee a fresh
      // round-trip to the server.
      const url = force
        ? `${this.baseUrl}company/getCompanySetting?_=${Date.now()}`
        : `${this.baseUrl}company/getCompanySetting`;
      const headers = force
        ? new HttpHeaders({ 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' })
        : undefined;
      const res = await firstValueFrom(
        this.http.get<any>(url, { headers })
      );

      const data = res?.data ?? null;
      if (!data) return null;

      // Store full settings
      setItemSync('company_settings', JSON.stringify(data), true);
      this.settings$.set(data);

      // Hydrate current company identity
      if (data.id || data.name) {
        const company: Company = {
          id:      data.id,
          name:    data.name,
          slug:    data.slug,
          logo:    data.logo ?? data.logoUrl ?? null,
          logoUrl: data.logoUrl ?? data.logo ?? null,
          ...data,
        };
        this.setCurrentCompany(company);
      }

      // Hydrate features from company.features[]
      const features: string[] = data.features ?? [];
      this.featureService.setFeatures(features);

      return data;
    } catch (err) {
      console.error('loadSettings failed:', err);
      return null;
    }
  }

  // ─── Load companies list ─────────────────────────────────────────────────

  async loadCompanies(currentCompanyId?: string): Promise<Company[]> {
    try {
      const res = await firstValueFrom(
        this.http.get<any>(`${this.baseUrl}company/getCompaniesList`)
      );
      const raw: any[] = res?.data ?? [];
      // The list carries the logo as the media-library object (`mediaUrl`), not as a plain `logo` / `logoUrl`.
      const mediaLogo = (c: any): string | null => {
        const m = c?.mediaUrl;
        const url: string | undefined = m && typeof m === 'object' ? (m.thumbnail || m.defaultUrl || m.original) : undefined;
        return url ?? null;
      };
      const list: Company[] = raw.map(c => ({
        ...c,
        id:      c.id,
        name:    c.name,
        slug:    c.slug,
        logo:    c.logo ?? c.logoUrl ?? mediaLogo(c),
        logoUrl: c.logoUrl ?? c.logo ?? mediaLogo(c),
      }));
      list.sort((a, b) =>
        (b.id === currentCompanyId ? 1 : 0) - (a.id === currentCompanyId ? 1 : 0)
      );
      this.companies$.set(list);
      return list;
    } catch {
      return [];
    }
  }

  /** True when `password` is the signed-in employee's password (`company/validatePassword`). */
  async validatePassword(password: string): Promise<boolean> {
    const res = await firstValueFrom(
      this.http.post<any>(`${this.baseUrl}company/validatePassword`, { password })
    );
    return res?.success === true;
  }

  // ─── Switch company ──────────────────────────────────────────────────────
  // GET /company/switchCompnay/:id  (typo kept intentionally)

  async switchCompany(companyId: string): Promise<any> {
    return firstValueFrom(
      this.http.get<any>(`${this.baseUrl}company/switchCompnay/${companyId}`)
    );
  }

  // ─── Feature helpers (delegates to FeatureService) ──────────────────────

  /** Accepts a single feature key or a list — true if ANY of the listed
   *  features is enabled on the plan. Some privileges are gated by more
   *  than one plan feature (e.g. a "campaigns" privilege behind stamp
   *  cards, points, or coupons), so a single-string check alone can't
   *  express that; `FeatureService.isEnabled` carries the actual any-match
   *  logic. */
  hasFeature(feature: string | string[]): boolean {
    return this.featureService.isEnabled(feature);
  }

  // ─── Import company data from .invobk file ────────────────────────────────

  /** `dryRun` checks the file and reports what would happen without writing; `onExisting` says what to do
   *  with records that already exist (matched by name). */
  async importCompanyData(file: File, opts: { dryRun?: boolean; onExisting?: 'update' | 'skip' } = {}): Promise<any> {
    const formData = new FormData();
    formData.append('filename', file.name);
    if (opts.dryRun) formData.append('dryRun', 'true');
    if (opts.onExisting) formData.append('onExisting', opts.onExisting);
    formData.append('filedata', file);
    return firstValueFrom(
      this.http.post<any>(`${this.baseUrl}company/importCompanyData`, formData)
    );
  }
}
