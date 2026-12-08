'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExcelUploadFile, SyncLogEntry } from '@/types/stock';

export interface AuthStatusResponse {
  authConfigured: boolean;
  databaseConfigured: boolean;
  storageConfigured: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    role: 'admin' | 'supervisor' | 'canvasser';
    canvasserName: string | null;
  } | null;
}

export function useAuthStatus() {
  return useQuery<AuthStatusResponse>({
    queryKey: ['auth-status'],
    queryFn: async () => {
      const res = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memeriksa status autentikasi');
      return (await res.json()) as AuthStatusResponse;
    },
    staleTime: 60 * 1000,
  });
}

export function useAdminSyncLogs(enabled = true) {
  return useQuery<{ logs: SyncLogEntry[] }>({
    queryKey: ['admin-sync-logs'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/admin/logs', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memuat riwayat sinkronisasi');
      }
      return json as { logs: SyncLogEntry[] };
    },
  });
}

export function useAdminExcelFiles(enabled = true) {
  return useQuery<{ files: ExcelUploadFile[] }>({
    queryKey: ['admin-excel-files'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/admin/files', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memuat daftar file Excel');
      }
      return json as { files: ExcelUploadFile[] };
    },
  });
}

export function useDeleteExcelFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(
        `/api/admin/files?id=${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus file Excel');
      return json as {
        ok: boolean;
        fileName: string;
        removedPayments: number;
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}
