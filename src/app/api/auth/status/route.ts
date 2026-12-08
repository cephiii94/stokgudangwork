import { NextResponse } from 'next/server';
import {
  isDatabaseConfigured,
  isNeonAuthConfigured,
  isS3StorageConfigured,
} from '@/lib/db/config';
import { getServerSessionUser } from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const authConfigured = isNeonAuthConfigured();
  const user = authConfigured ? await getServerSessionUser() : null;

  return NextResponse.json({
    authConfigured,
    databaseConfigured: isDatabaseConfigured(),
    storageConfigured: isS3StorageConfigured(),
    user,
  });
}
