'use client';

import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RotateCw,
} from 'lucide-react';
import { PAGE_SIZE_OPTIONS } from '@/hooks/use-pagination';
import { cn, formatNumber } from '@/lib/utils';

export interface PaginationBarProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  pageSizeOptions?: readonly number[];
  className?: string;
}

export function PaginationBar({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  isRefreshing = false,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  className,
}: PaginationBarProps) {
  const [draftPage, setDraftPage] = useState<string | null>(null);

  if (totalItems === 0) {
    return null;
  }

  const isFirst = currentPage <= 1;
  const isLast = currentPage >= totalPages;

  const commitDraft = () => {
    if (draftPage === null) return;
    const parsed = parseInt(draftPage, 10);
    if (!Number.isNaN(parsed) && parsed >= 1) {
      onPageChange(Math.min(parsed, totalPages));
    }
    setDraftPage(null);
  };

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-[var(--border-color)] bg-[var(--bg-surface)] px-4 py-3 text-xs sm:justify-start',
        className
      )}
    >
      {/* Navigation Controls: « ‹ [ 1 ] / 2 › » */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(1)}
          disabled={isFirst}
          aria-label="Halaman pertama"
          title="Halaman pertama"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronsLeft className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={isFirst}
          aria-label="Halaman sebelumnya"
          title="Halaman sebelumnya"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="mx-1 flex items-center gap-1.5">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Nomor halaman"
            value={draftPage ?? String(currentPage)}
            onFocus={() => setDraftPage(String(currentPage))}
            onChange={(e) => setDraftPage(e.target.value.replace(/[^\d]/g, ''))}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitDraft();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setDraftPage(null);
                e.currentTarget.blur();
              }
            }}
            className="h-8 w-12 rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] px-1.5 text-center text-xs font-semibold text-blue-600 outline-none transition focus:border-[var(--brand-primary)] dark:text-blue-400"
          />
          <span className="whitespace-nowrap text-xs font-medium text-[var(--text-secondary)]">
            / {formatNumber(totalPages)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={isLast}
          aria-label="Halaman berikutnya"
          title="Halaman berikutnya"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => onPageChange(totalPages)}
          disabled={isLast}
          aria-label="Halaman terakhir"
          title="Halaman terakhir"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)] disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronsRight className="h-4 w-4" />
        </button>
      </div>

      {/* Divider */}
      <span
        aria-hidden="true"
        className="hidden h-4 w-px bg-[var(--border-color)] sm:inline-block"
      />

      {/* Refresh + Total Records */}
      <div className="flex items-center gap-2 text-[var(--text-primary)]">
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Muat ulang data"
            title="Muat ulang data"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-page)] hover:text-[var(--brand-primary)] disabled:opacity-50"
          >
            <RotateCw
              className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')}
            />
          </button>
        )}
        <span className="whitespace-nowrap text-xs font-medium text-[var(--text-primary)]">
          Total: {formatNumber(totalItems)} records
        </span>
      </div>

      {/* Records Per Page Selector */}
      <div className="flex items-center gap-2">
        <div className="relative">
          <select
            aria-label="Jumlah data per halaman"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="h-8 appearance-none rounded-md border border-[var(--border-color)] bg-[var(--bg-surface)] pl-3.5 pr-8 text-xs font-semibold text-blue-600 outline-none transition hover:border-[var(--brand-primary)] focus:border-[var(--brand-primary)] dark:text-blue-400"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
        </div>
        <span className="whitespace-nowrap text-xs font-medium text-[var(--text-secondary)]">
          Records Per Page
        </span>
      </div>
    </div>
  );
}
