'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  StockDataset,
  StockOpnameItem,
  StockOpnameRecord,
} from '@/types/stock';

export function useStockDataset() {
  return useQuery<StockDataset>({
    queryKey: ['stock-dataset'],
    queryFn: async () => {
      const res = await fetch('/api/stock', { cache: 'no-store' });
      if (!res.ok) throw new Error('Gagal memuat data stok');
      return res.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useStockOpnames(filters: { date?: string; location?: string }) {
  return useQuery<{
    records: StockOpnameRecord[];
    storage: 'supabase' | 'local_file';
  }>({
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
