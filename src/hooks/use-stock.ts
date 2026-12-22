'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  StockDataset,
  StockOpnameItem,
  StockOpnameRecord,
} from '@/types/stock';

export function useStockDataset(enabled = true) {
  return useQuery<StockDataset>({
    queryKey: ['stock-dataset'],
    enabled,
    queryFn: async () => {
      const res = await fetch('/api/stock', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat data stok');
      return res.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useStockOpnames(
  filters: { date?: string; location?: string },
  options?: { enabled?: boolean }
) {
  return useQuery<{
    records: StockOpnameRecord[];
    storage: 'neon' | 'local_file';
  }>({
    enabled: options?.enabled ?? true,
    queryKey: ['stock-opnames', filters.date ?? '', filters.location ?? 'All'],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.date) params.set('date', filters.date);
      if (filters.location && filters.location !== 'All') {
        params.set('location', filters.location);
      }
      const res = await fetch(`/api/stock-opname?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Gagal memuat riwayat Stock Opname');
      return res.json();
    },
  });
}

export function useSaveStockOpname() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      date: string;
      location: string;
      catatanUmum?: string;
      items: StockOpnameItem[];
    }) => {
      const res = await fetch('/api/stock-opname', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan SO');
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-opnames'] });
    },
  });
}

export function useDeleteStockOpname() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/stock-opname?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menghapus SO');
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-opnames'] });
    },
  });
}

export function useSaveGudangItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      id?: string;
      originalNama?: string;
      nama: string;
      provider: string;
      jenis: string;
      tipe: string;
      stok: number;
    }) => {
      const res = await fetch('/api/admin/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan data stok gudang');
      }
      return json as { ok: boolean; created: boolean; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-dataset'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}

export function useDeleteGudangItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { id?: string; nama?: string }) => {
      const params = new URLSearchParams();
      if (payload.id) params.set('id', payload.id);
      if (payload.nama) params.set('nama', payload.nama);
      const res = await fetch(`/api/admin/stock?${params.toString()}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menghapus SKU stok gudang');
      }
      return json as { ok: boolean; nama: string; message: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-dataset'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}

export function useBatchEditCanvasserSn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      productId?: string;
      productName: string;
      provider?: string;
      jenis?: string;
      tipe?: string;
      updates: Array<{
        rowId?: string;
        originalSn: string;
        sn: string;
        status: 'Alokasi' | 'Sell In' | 'Gudang';
        canvasser: string;
        alokasiAwal?: string | null;
      }>;
      creates: Array<{
        sn: string;
        status: 'Alokasi' | 'Sell In' | 'Gudang';
        canvasser: string;
        alokasiAwal?: string | null;
      }>;
      deletes: Array<{
        rowId?: string;
        sn: string;
      }>;
    }) => {
      const res = await fetch('/api/admin/stock', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan perubahan SN Canvasser');
      }
      return json as {
        ok: boolean;
        updatedCount: number;
        createdCount: number;
        deletedCount: number;
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-dataset'] });
      queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    },
  });
}
