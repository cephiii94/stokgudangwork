export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export function getFirebaseEndpoint(): string {
  return (
    process.env.FIREBASE_RTDB_ENDPOINT ||
    'https://project-notonlen-default-rtdb.asia-southeast1.firebasedatabase.app/stok_ppu.json'
  );
}
