export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function isNeonAuthConfigured(): boolean {
  return Boolean(
    process.env.NEON_AUTH_BASE_URL?.trim() &&
      process.env.NEON_AUTH_COOKIE_SECRET?.trim() &&
      process.env.NEON_AUTH_COOKIE_SECRET.trim().length >= 32
  );
}

export function isS3StorageConfigured(): boolean {
  return Boolean(
    process.env.S3_ENDPOINT?.trim() &&
      process.env.S3_BUCKET?.trim() &&
      process.env.S3_ACCESS_KEY_ID?.trim() &&
      process.env.S3_SECRET_ACCESS_KEY?.trim()
  );
}

export function getFirebaseEndpoint(): string {
  return (
    process.env.FIREBASE_RTDB_ENDPOINT ||
    'https://project-notonlen-default-rtdb.asia-southeast1.firebasedatabase.app/stok_ppu.json'
  );
}
