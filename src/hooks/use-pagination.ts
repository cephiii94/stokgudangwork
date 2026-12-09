'use client';

import { useMemo, useState } from 'react';

export const DEFAULT_PAGE_SIZE = 10;

export const PAGE_SIZE_OPTIONS = [
  5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
] as const;

export interface UsePaginationOptions {
  defaultPageSize?: number;
  resetKey?: string | number;
}

export interface PaginationState<T> {
  currentPage: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  paginatedItems: T[];
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}

export function usePagination<T>(
  items: T[],
  options?: UsePaginationOptions
): PaginationState<T> {
  const defaultPageSize = options?.defaultPageSize ?? DEFAULT_PAGE_SIZE;
  const resetKey = options?.resetKey;

  const [pageSize, setPageSizeState] = useState<number>(defaultPageSize);
  const [pageState, setPageState] = useState<{
    page: number;
    key: string | number | undefined;
  }>({
    page: 1,
    key: resetKey,
  });

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const rawPage = pageState.key === resetKey ? pageState.page : 1;
  const currentPage = Math.min(Math.max(1, rawPage), totalPages);
  const startIndex = (currentPage - 1) * pageSize;

  const paginatedItems = useMemo(
    () => items.slice(startIndex, startIndex + pageSize),
    [items, startIndex, pageSize]
  );

  const setPage = (nextPage: number) => {
    const clamped = Math.min(Math.max(1, Math.floor(nextPage)), totalPages);
    setPageState({ page: clamped, key: resetKey });
  };

  const setPageSize = (nextSize: number) => {
    if (!Number.isFinite(nextSize) || nextSize <= 0) return;
    setPageSizeState(nextSize);
    setPageState({ page: 1, key: resetKey });
  };

  return {
    currentPage,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    paginatedItems,
    setPage,
    setPageSize,
  };
}
