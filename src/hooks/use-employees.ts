'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EmployeeDirectoryItem,
  EmployeeImportItem,
  EmployeeRecord,
  EmployeeStatus,
  SyncMode,
} from '@/types/stock';

export function useEmployees(enabled = true) {
  return useQuery<{
    employees: EmployeeRecord[];
    storage: 'neon' | 'local_file';
  }>({
    queryKey: ['admin-employees'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/employees', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memuat database karyawan');
      }
      return json as {
        employees: EmployeeRecord[];
        storage: 'neon' | 'local_file';
      };
    },
  });
}

export function useEmployeeDirectory(enabled = true) {
  return useQuery<{
    employees: EmployeeDirectoryItem[];
    storage: 'neon' | 'local_file';
  }>({
    queryKey: ['employee-directory'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/employees?directory=1', {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memuat daftar karyawan');
      }
      return json as {
        employees: EmployeeDirectoryItem[];
        storage: 'neon' | 'local_file';
      };
    },
  });
}

export function useSaveEmployee() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      employeeCode?: string;
      fullName: string;
      position?: string;
      spvName?: string;
      phone?: string;
      username?: string;
      status?: EmployeeStatus;
      joinDate?: string | null;
      notes?: string;
    }) => {
      const isEdit = Boolean(payload.id);
      const res = await fetch('/api/employees', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan data karyawan');
      }
      return json as {
        ok: boolean;
        employee: EmployeeRecord;
        message: string;
        storage: 'neon' | 'local_file';
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee-directory'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}

export function useImportEmployees() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      employees: EmployeeImportItem[];
      mode: SyncMode;
      fileName?: string;
      fileSize?: number;
    }) => {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bulk: true,
          ...payload,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal mengimpor data karyawan');
      }
      return json as {
        ok: boolean;
        insertedCount: number;
        updatedCount: number;
        removedCount: number;
        totalProcessed: number;
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee-directory'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}

export function useDeleteEmployee() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(
        `/api/employees?id=${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menghapus data karyawan');
      }
      return json as { ok: boolean; deleted: boolean; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-employees'] });
      queryClient.invalidateQueries({ queryKey: ['employee-directory'] });
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    },
  });
}
