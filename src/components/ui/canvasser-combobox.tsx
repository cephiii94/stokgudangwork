'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, PencilLine, UserCheck, Users, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CanvasserComboboxOption {
  name: string;
  canvasserId?: string;
  spv?: string;
  source?: 'karyawan' | 'payment';
}

interface CanvasserComboboxProps {
  value: string;
  onChange: (value: string, matchedOption?: CanvasserComboboxOption) => void;
  options: CanvasserComboboxOption[];
  placeholder?: string;
  listTitle?: string;
  required?: boolean;
  disabled?: boolean;
  showSpvBadge?: boolean;
}

export function CanvasserCombobox({
  value,
  onChange,
  options,
  placeholder = 'Pilih dari dropdown atau ketik manual...',
  listTitle = 'Daftar Canvasser',
  required = false,
  disabled = false,
  showSpvBadge = true,
}: CanvasserComboboxProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  const trimmedQuery = value.trim();
  const normalizedQuery = trimmedQuery.replace(/\s+/g, ' ').toLowerCase();

  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) return options;
    return options.filter((opt) => {
      const nameMatch = opt.name.toLowerCase().includes(normalizedQuery);
      const idMatch = (opt.canvasserId ?? '')
        .toLowerCase()
        .includes(normalizedQuery);
      const spvMatch = (opt.spv ?? '').toLowerCase().includes(normalizedQuery);
      return nameMatch || idMatch || spvMatch;
    });
  }, [options, normalizedQuery]);

  const exactOption = useMemo(() => {
    if (!normalizedQuery) return undefined;
    return options.find(
      (opt) =>
        opt.name.replace(/\s+/g, ' ').trim().toLowerCase() === normalizedQuery
    );
  }, [options, normalizedQuery]);

  const handleSelectOption = (opt: CanvasserComboboxOption) => {
    onChange(opt.name, opt);
    setOpen(false);
    setHighlightIndex(-1);
  };

  const handleInputChange = (nextRaw: string) => {
    const normNext = nextRaw.replace(/\s+/g, ' ').trim().toLowerCase();
    const matched = normNext
      ? options.find(
          (opt) =>
            opt.name.replace(/\s+/g, ' ').trim().toLowerCase() === normNext
        )
      : undefined;
    onChange(nextRaw, matched);
    setOpen(true);
    setHighlightIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setHighlightIndex(-1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightIndex(0);
        return;
      }
      if (filteredOptions.length > 0) {
        setHighlightIndex((prev) =>
          prev < filteredOptions.length - 1 ? prev + 1 : 0
        );
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && filteredOptions.length > 0) {
        setHighlightIndex((prev) =>
          prev > 0 ? prev - 1 : filteredOptions.length - 1
        );
      }
      return;
    }
    if (e.key === 'Enter' && open) {
      if (highlightIndex >= 0 && highlightIndex < filteredOptions.length) {
        e.preventDefault();
        handleSelectOption(filteredOptions[highlightIndex]);
      } else {
        setOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          required={required}
          disabled={disabled}
          value={value}
          onFocus={() => {
            if (!disabled) setOpen(true);
          }}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          className={cn(
            'w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-3 text-xs text-[var(--text-primary)] outline-none transition focus:border-[var(--brand-primary)]',
            trimmedQuery ? 'pr-14' : 'pr-9',
            disabled && 'cursor-not-allowed opacity-60'
          )}
        />

        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {trimmedQuery && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange('', undefined);
                setHighlightIndex(-1);
                inputRef.current?.focus();
                setOpen(true);
              }}
              aria-label="Hapus pilihan canvasser"
              className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-slate-200/70 hover:text-[var(--text-primary)] dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              setOpen((prev) => {
                const next = !prev;
                if (next) inputRef.current?.focus();
                return next;
              });
            }}
            aria-label="Buka dropdown daftar canvasser"
            className="rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-slate-200/70 hover:text-[var(--text-primary)] dark:hover:bg-slate-700"
          >
            <ChevronDown
              className={cn(
                'h-4 w-4 transition-transform duration-150',
                open && 'rotate-180 text-[var(--brand-primary)]'
              )}
            />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] shadow-xl">
          <div className="flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-page)]/80 px-3 py-1.5 text-[10px] font-semibold text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 uppercase tracking-wide">
              <Users className="h-3 w-3 text-[var(--brand-primary)]" />
              {listTitle} ({filteredOptions.length})
            </span>
            <span className="font-normal">Pilih atau ketik manual</span>
          </div>

          <div
            id={listboxId}
            role="listbox"
            className="max-h-56 overflow-y-auto p-1"
          >
            {/* Opsi pakai nama manual jika teks yang diketik belum ada di dropdown */}
            {trimmedQuery && !exactOption && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(trimmedQuery, undefined);
                  setOpen(false);
                }}
                className="mb-1 flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/5 px-2.5 py-2 text-left text-xs transition hover:bg-[var(--brand-primary)]/10"
              >
                <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[var(--brand-primary)]">
                  <PencilLine className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Gunakan manual: &ldquo;{trimmedQuery}&rdquo;
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-[var(--brand-primary)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)]">
                  Manual
                </span>
              </button>
            )}

            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
                {options.length === 0
                  ? 'Belum ada daftar Canvasser tersimpan. Ketik nama secara manual atau isi Database Karyawan di menu Admin.'
                  : 'Tidak ada nama di daftar yang cocok — Anda tetap bisa pakai nama yang diketik di atas.'}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected =
                  exactOption !== undefined &&
                  opt.name.toLowerCase() === exactOption.name.toLowerCase();
                const isHighlighted = idx === highlightIndex;

                return (
                  <button
                    key={`${opt.name.toLowerCase()}::${opt.canvasserId ?? ''}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightIndex(idx)}
                    onClick={() => handleSelectOption(opt)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition',
                      isSelected
                        ? 'bg-[var(--brand-primary)]/10 font-semibold text-[var(--brand-primary)]'
                        : isHighlighted
                        ? 'bg-slate-100 text-[var(--text-primary)] dark:bg-slate-800'
                        : 'text-[var(--text-primary)] hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold">
                          {opt.name}
                        </span>
                        {opt.source === 'karyawan' && (
                          <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                            Karyawan
                          </span>
                        )}
                      </div>
                      {(opt.canvasserId || (showSpvBadge && opt.spv)) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                          {opt.canvasserId && (
                            <span className="font-mono text-[var(--brand-primary)]">
                              {opt.canvasserId}
                            </span>
                          )}
                          {showSpvBadge && opt.spv && (
                            <span className="inline-flex items-center gap-0.5 truncate">
                              <UserCheck className="h-2.5 w-2.5 shrink-0" />
                              {opt.spv}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
