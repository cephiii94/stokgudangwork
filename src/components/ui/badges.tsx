'use client';

import React from 'react';
import { cn } from '@/lib/utils';

export function ProviderBadge({ provider }: { provider: string }) {
  const key = provider.toLowerCase();
  const styles =
    key === 'xl'
      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
      : key === 'axis'
      ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300'
      : key === 'smartfren'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide',
        styles
      )}
    >
      {provider || '-'}
    </span>
  );
}

export function JenisBadge({ jenis }: { jenis: string }) {
  const label = jenis.replace(/-/g, ' ');
  const isVoucher = jenis.includes('voucher');
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
        isVoucher
          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
          : 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
      )}
    >
      {label || '-'}
    </span>
  );
}

export function TipeBadge({ tipe }: { tipe: string }) {
  const isPaket = tipe.toLowerCase() === 'paket';
  const isDompul = tipe.toLowerCase() === 'dompul';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
        isPaket
          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
          : isDompul
          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300'
          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
      )}
    >
      {tipe || '-'}
    </span>
  );
}
