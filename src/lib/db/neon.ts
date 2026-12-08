import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { isDatabaseConfigured } from '@/lib/db/config';

let cachedSql: NeonQueryFunction<false, false> | null = null;

export function getNeonSql(): NeonQueryFunction<false, false> | null {
  if (!isDatabaseConfigured()) return null;
  if (cachedSql) return cachedSql;

  cachedSql = neon(process.env.DATABASE_URL!.trim());
  return cachedSql;
}
