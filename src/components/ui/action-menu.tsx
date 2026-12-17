'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  variant?: 'default' | 'primary' | 'success' | 'danger';
  disabled?: boolean;
  dividerBefore?: boolean;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  ariaLabel?: string;
  buttonClassName?: string;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  right: number;
}

const VARIANT_CLASSES: Record<
  NonNullable<ActionMenuItem['variant']>,
  string
> = {
  default:
    'text-[var(--text-primary)] hover:bg-slate-100/90 dark:hover:bg-slate-800/80',
  primary:
    'text-[var(--brand-primary)] font-semibold hover:bg-indigo-50/90 dark:hover:bg-indigo-950/50',
  success:
    'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50/90 dark:hover:bg-emerald-950/50',
  danger:
    'text-rose-600 dark:text-rose-400 hover:bg-rose-50/90 dark:hover:bg-rose-950/50',
};

export function ActionMenu({
  items,
  ariaLabel = 'Buka menu aksi',
  buttonClassName,
}: ActionMenuProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const visibleItems = items.filter(Boolean);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    const handleViewportChange = () => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [open]);

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }

    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;

    const estimatedHeight = visibleItems.length * 38 + 16;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    const rightOffset = Math.max(
      12,
      Math.min(window.innerWidth - rect.right, window.innerWidth - 208)
    );

    setCoords(
      openUpward
        ? {
            bottom: window.innerHeight - rect.top + 6,
            right: rightOffset,
          }
        : {
            top: rect.bottom + 6,
            right: rightOffset,
          }
    );
    setOpen(true);
  };

  if (visibleItems.length === 0) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-transparent text-[var(--text-secondary)] transition hover:border-[var(--border-color)] hover:bg-[var(--bg-page)] hover:text-[var(--text-primary)]',
          open &&
            'border-[var(--border-color)] bg-[var(--bg-page)] text-[var(--text-primary)]',
          buttonClassName
        )}
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              right: coords.right,
              zIndex: 60,
            }}
            className="min-w-[184px] overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1.5 shadow-xl ring-1 ring-black/5 dark:ring-white/5"
          >
            {visibleItems.map((item) => (
              <React.Fragment key={item.id}>
                {item.dividerBefore && (
                  <div className="my-1 border-t border-[var(--border-color)]" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    item.onClick();
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition disabled:pointer-events-none disabled:opacity-45',
                    VARIANT_CLASSES[item.variant ?? 'default']
                  )}
                >
                  {item.icon && (
                    <span className="shrink-0 opacity-90">{item.icon}</span>
                  )}
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
