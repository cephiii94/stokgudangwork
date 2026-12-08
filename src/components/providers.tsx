'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';

type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  toggleTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

function getPreferredTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem('theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

const themeListeners = new Set<() => void>();

function subscribeTheme(callback: () => void) {
  themeListeners.add(callback);
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => callback();
  mediaQuery.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    themeListeners.delete(callback);
    mediaQuery.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

function getServerTheme(): Theme {
  return 'light';
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 30_000,
          },
        },
      })
  );

  const theme = useSyncExternalStore(
    subscribeTheme,
    getPreferredTheme,
    getServerTheme
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: Theme = getPreferredTheme() === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    themeListeners.forEach((listener) => listener());
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeContext.Provider value={{ theme, toggleTheme }}>
        <ToastContext.Provider value={{ showToast }}>
          {children}

          {/* Toast Stack */}
          <div className="fixed bottom-20 right-4 z-[100] flex max-w-sm flex-col gap-2 md:bottom-6">
            {toasts.map((toast) => {
              const Icon =
                toast.type === 'success'
                  ? CheckCircle2
                  : toast.type === 'error'
                  ? XCircle
                  : toast.type === 'warning'
                  ? AlertTriangle
                  : Info;

              const colorClass =
                toast.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/90 dark:text-emerald-100'
                  : toast.type === 'error'
                  ? 'border-rose-500/40 bg-rose-50 text-rose-900 dark:bg-rose-950/90 dark:text-rose-100'
                  : toast.type === 'warning'
                  ? 'border-amber-500/40 bg-amber-50 text-amber-900 dark:bg-amber-950/90 dark:text-amber-100'
                  : 'border-blue-500/40 bg-blue-50 text-blue-900 dark:bg-blue-950/90 dark:text-blue-100';

              return (
                <div
                  key={toast.id}
                  className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur ${colorClass}`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="flex-1 leading-snug">{toast.message}</p>
                  <button
                    onClick={() => dismissToast(toast.id)}
                    className="opacity-70 transition hover:opacity-100"
                    aria-label="Tutup notifikasi"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </ToastContext.Provider>
      </ThemeContext.Provider>
    </QueryClientProvider>
  );
}
