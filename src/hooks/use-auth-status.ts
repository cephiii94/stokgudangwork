'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BatchUserImportItem,
  ExcelUploadFile,
  SyncLogEntry,
} from '@/types/stock';

export type AppUserRole = 'admin' | 'supervisor' | 'canvasser' | 'guest';

export interface AuthStatusResponse {
  authConfigured: boolean;
  databaseConfigured: boolean;
  storageConfigured: boolean;
  hasUsers?: boolean;
  isGuest?: boolean;
  user: {
    id: string;
    username: string | null;
    email: string;
    name: string;
    role: AppUserRole;
    spvName: string | null;
    canvasserName: string | null;
    employeeCode?: string | null;
  } | null;
}

export interface AdminUserItem {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: AppUserRole;
  spvName: string;
  canvasserName: string;
  createdAt: string;
  updatedAt: string;
}

export function useAuthStatus() {
  return useQuery<AuthStatusResponse>({
    queryKey: ['auth-status'],
    queryFn: async () => {
      const res = await fetch('/api/auth/status', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memeriksa status autentikasi');
      return (await res.json()) as AuthStatusResponse;
    },
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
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

export function useRenameExcelFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id: string; fileName: string }) => {
      const res = await fetch('/api/admin/files', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengubah nama file Excel');
      }
      return json as {
        ok: boolean;
        file: ExcelUploadFile;
        previousFileName: string;
        updatedPayments: number;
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

export interface BatchEditExcelRowUpdate {
  id: string;
  rowNo?: number | null;
  date: string;
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct: number;
  nominal: number;
  metode?: string;
  catatan?: string;
}

export interface BatchEditExcelRowCreate {
  rowNo?: number | null;
  date: string;
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct: number;
  nominal: number;
  metode?: string;
  catatan?: string;
}

export function useBatchEditExcelFilePayments() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      fileId: string;
      updates: BatchEditExcelRowUpdate[];
      creates: BatchEditExcelRowCreate[];
      deleteIds: string[];
    }) => {
      const res = await fetch('/api/admin/files/rows', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json.error || 'Gagal menyimpan perubahan isi file Excel'
        );
      }
      return json as {
        ok: boolean;
        updatedCount: number;
        createdCount: number;
        deletedCount: number;
        remainingCount: number;
        file: ExcelUploadFile;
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

export function useAdminUsers(enabled = true) {
  return useQuery<{ users: AdminUserItem[]; databaseConfigured: boolean }>({
    queryKey: ['admin-users'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/admin/users', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memuat daftar user');
      }
      return json as { users: AdminUserItem[]; databaseConfigured: boolean };
    },
  });
}

export function useCreateAdminUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      username: string;
      fullName: string;
      email?: string;
      password: string;
      role: AppUserRole;
      spvName?: string;
      canvasserName?: string;
    }) => {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal membuat user');
      return json as { ok: boolean; user: AdminUserItem; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useUpdateAdminUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id: string;
      username?: string;
      fullName?: string;
      email?: string;
      newPassword?: string;
      role: AppUserRole;
      spvName?: string;
      canvasserName?: string;
    }) => {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memperbarui user');
      return json as { ok: boolean; user: AdminUserItem; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });
}

export function useDeleteAdminUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(
        `/api/admin/users?id=${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus user');
      return json as { ok: boolean; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export interface BatchUserImportRowResult {
  rowNo: number;
  username: string;
  email: string;
  fullName: string;
  role: AppUserRole | null;
  spvName: string;
  canvasserName: string;
  matchedEmployee: {
    employeeCode: string;
    fullName: string;
    position: string;
    spvName: string;
    matchedBy: 'username' | 'employee_code';
  } | null;
  status: 'created' | 'updated' | 'skipped' | 'failed';
  message: string;
}

export interface BatchUserImportResponse {
  ok: boolean;
  totalProcessed: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  matchedEmployeeCount: number;
  results: BatchUserImportRowResult[];
  message: string;
}

export function useBatchImportAdminUsers() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      users: BatchUserImportItem[];
      mode?: 'skip_existing' | 'update_existing';
      onlyMatchedEmployees?: boolean;
      fileName?: string;
      fileSize?: number;
    }) => {
      const res = await fetch('/api/admin/users/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengimpor batch akun user');
      }
      return json as BatchUserImportResponse;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}

export function useSyncUsersWithEmployees() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/admin/users/batch', {
        method: 'PATCH',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json.error || 'Gagal menyinkronkan user dengan Database Karyawan'
        );
      }
      return json as {
        ok: boolean;
        syncedCount: number;
        matchedProfilesCount: number;
        totalProfilesChecked: number;
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });
}
