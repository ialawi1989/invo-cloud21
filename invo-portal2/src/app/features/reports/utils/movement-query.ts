import { ReportApiFilter } from '../models/report.model';

/** URL params that open a product's Product Movement for the same period and branches. */
export function movementQuery(f: ReportApiFilter, productId: string): Record<string, string | null> {
  return {
    preset: f.fromDate ? 'custom' : null, fromDate: f.fromDate ?? null, toDate: f.toDate ?? null,
    branches: f.branches?.length ? f.branches.join(',') : null, products: productId,
  };
}
