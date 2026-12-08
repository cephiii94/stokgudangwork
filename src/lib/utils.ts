import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatNumber(num: number | string | null | undefined): string {
  const parsed = Number(num ?? 0);
  if (Number.isNaN(parsed)) return '0';
  return parsed.toLocaleString('id-ID');
}

export function formatRupiah(amount: number | string | null | undefined): string {
  const parsed = Number(amount ?? 0);
  if (Number.isNaN(parsed)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(parsed);
}

const MONTH_MAP: Record<string, number> = {
  januari: 0,
  februari: 1,
  maret: 2,
  april: 3,
  mei: 4,
  juni: 5,
  juli: 6,
  agustus: 7,
  september: 8,
  oktober: 9,
  november: 10,
  desember: 11,
};

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function formatIndonesianDate(date: Date = new Date()): string {
  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

export function isDateToday(dateString: string | null | undefined): boolean {
  if (!dateString || typeof dateString !== 'string') return false;
  const parts = dateString.trim().split(/\s+/);
  if (parts.length < 3) return false;

  const day = parseInt(parts[0], 10);
  const month = MONTH_MAP[parts[1].toLowerCase()];
  const year = parseInt(parts[2], 10);

  if (Number.isNaN(day) || month === undefined || Number.isNaN(year)) {
    return false;
  }

  const today = new Date();
  return (
    today.getFullYear() === year &&
    today.getMonth() === month &&
    today.getDate() === day
  );
}

export function normalizeSlug(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, '-');
}

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}
