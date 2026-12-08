import { NextResponse } from 'next/server';
import {
  isDatabaseConfigured,
  isNeonAuthConfigured,
  isS3StorageConfigured,
} from '@/lib/db/config';
import {
  getServerSessionUser,
  hasAnyRegisteredProfile,
} from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const authConfigured = isNeonAuthConfigured();
  const [user, hasUsers] = await Promise.all([
    authConfigured ? getServerSessionUser() : Promise.resolve(null),
    hasAnyRegisteredProfile(),
  ]);

  return NextResponse.json(
    {
      authConfigured,
      databaseConfigured: isDatabaseConfigured(),
      storageConfigured: isS3StorageConfigured(),
      hasUsers,
      user,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}
