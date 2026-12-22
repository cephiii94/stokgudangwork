'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  PaymentRecord,
  PaymentStatus,
  PaymentUploadRecord,
} from '@/types/stock';

export function usePayments(
  filters: {
    date?: string;
    month?: string;
    spv?: string;
    canvasser?: string;
    status?: string;
    search?: string;
  },
  options?: { enabled?: boolean }
) {
  return useQuery<{
    records: PaymentRecord[];
    pendingUploads: PaymentUploadRecord[];
    storage: 'neon' | 'local_file';
    objectStorageConfigured: boolean;
  }>({
    enabled: options?.enabled ?? true,
    queryKey: [
      'payments',
      filters.date ?? '',
      filters.month ?? '',
      filters.spv ?? 'All',
      filters.canvasser ?? 'All',
      filters.status ?? 'All',
      filters.search ?? '',
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.date) params.set('date', filters.date);
      if (filters.month && filters.month !== 'All') {
        params.set('month', filters.month);
      }
      if (filters.spv && filters.spv !== 'All') {
        params.set('spv', filters.spv);
      }
      if (filters.canvasser && filters.canvasser !== 'All') {
        params.set('canvasser', filters.canvasser);
      }
      if (filters.status && filters.status !== 'All') {
        params.set('status', filters.status);
      }
      if (filters.search?.trim()) {
        params.set('search', filters.search.trim());
      }

      const res = await fetch(`/api/payments?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memuat data payment');
      return json;
    },
  });
}

export function useSavePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (formData: FormData) => {
      const res = await fetch('/api/payments', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan payment');
      return json as {
        record: PaymentRecord;
        records?: PaymentRecord[];
        updatedCount?: number;
        addedCount?: number;
        storage: 'neon' | 'local_file';
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
    },
  });
}

export function useUpdatePaymentStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id: string; status: PaymentStatus }) => {
      const res = await fetch('/api/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memperbarui status payment');
      }
      return json as {
        record: PaymentRecord;
        records?: PaymentRecord[];
        updatedCount?: number;
        addedCount?: number;
        storage: 'neon' | 'local_file';
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
    },
  });
}

export function useDeletePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/payments?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus payment');
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
    },
  });
}

export function useSavePaymentUpload() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (formData: FormData) => {
      const res = await fetch('/api/payments/uploads', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan upload bukti payment');
      }
      return json as {
        upload: PaymentUploadRecord;
        uploads?: PaymentUploadRecord[];
        addedCount?: number;
        matchedImmediately: boolean;
        matchedCount: number;
        replacedExistingPending: boolean;
        storage: 'neon' | 'local_file';
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
    },
  });
}

export function useDeletePaymentUpload() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(
        `/api/payments/uploads?id=${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
        }
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menghapus upload bukti payment');
      }
      return json as {
        deleted: boolean;
        remainingReceiptsCount?: number;
        storage: 'neon' | 'local_file';
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
    },
  });
}
