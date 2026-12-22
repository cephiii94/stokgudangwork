'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  CheckCircle2,
  AlertTriangle,
  Info,
  XCircle,
  X,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BACKGROUND_PRESETS,
  DEFAULT_BACKGROUND_SETTINGS,
  findBackgroundPreset,
  type BackgroundPreset,
  type BackgroundSettings,
  type GlassStyleMode,
} from '@/lib/background-presets';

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

interface BackgroundContextValue {
  settings: BackgroundSettings;
  activePreset: BackgroundPreset;
  presets: BackgroundPreset[];
  presetIndex: number;
  setPreset: (presetId: string) => void;
  cyclePreset: (direction: 1 | -1) => void;
  setCustomImage: (imageUrl: string | null) => void;
  setGlassMode: (mode: GlassStyleMode) => void;
  toggleGlassMode: () => void;
  toggleAmbientMotion: () => void;
  resetBackground: () => void;
}

const BackgroundContext = createContext<BackgroundContextValue>({
  settings: DEFAULT_BACKGROUND_SETTINGS,
  activePreset: BACKGROUND_PRESETS[0],
  presets: BACKGROUND_PRESETS,
  presetIndex: 0,
  setPreset: () => {},
  cyclePreset: () => {},
  setCustomImage: () => {},
  setGlassMode: () => {},
  toggleGlassMode: () => {},
  toggleAmbientMotion: () => {},
  resetBackground: () => {},
});

export function useBackground() {
  return useContext(BackgroundContext);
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

export interface ConfirmOptions {
  title: string;
  description: string;
  details?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'info';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn>(async () => false);

export function useConfirm() {
  return useContext(ConfirmContext);
}

const TOAST_META: Record<
  ToastType,
  {
    label: string;
    icon: typeof CheckCircle2;
    borderCls: string;
    iconBoxCls: string;
    titleCls: string;
    progressCls: string;
  }
> = {
  success: {
    label: 'Berhasil',
    icon: CheckCircle2,
    borderCls: 'border-emerald-500/30 dark:border-emerald-500/35',
    iconBoxCls:
      'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-300',
    titleCls: 'text-emerald-700 dark:text-emerald-300',
    progressCls: 'bg-gradient-to-r from-emerald-500 to-teal-400',
  },
  error: {
    label: 'Gagal',
    icon: XCircle,
    borderCls: 'border-rose-500/35 dark:border-rose-500/40',
    iconBoxCls:
      'bg-rose-500/15 text-rose-600 ring-1 ring-rose-500/20 dark:bg-rose-500/20 dark:text-rose-300',
    titleCls: 'text-rose-700 dark:text-rose-300',
    progressCls: 'bg-gradient-to-r from-rose-500 to-red-400',
  },
  warning: {
    label: 'Perhatian',
    icon: AlertTriangle,
    borderCls: 'border-amber-500/35 dark:border-amber-500/40',
    iconBoxCls:
      'bg-amber-500/15 text-amber-600 ring-1 ring-amber-500/20 dark:bg-amber-500/20 dark:text-amber-300',
    titleCls: 'text-amber-700 dark:text-amber-300',
    progressCls: 'bg-gradient-to-r from-amber-500 to-orange-400',
  },
  info: {
    label: 'Informasi',
    icon: Info,
    borderCls: 'border-blue-500/30 dark:border-blue-500/35',
    iconBoxCls:
      'bg-blue-500/15 text-blue-600 ring-1 ring-blue-500/20 dark:bg-blue-500/20 dark:text-blue-300',
    titleCls: 'text-blue-700 dark:text-blue-300',
    progressCls: 'bg-gradient-to-r from-blue-500 to-indigo-400',
  },
};

function getPreferredTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem('theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return 'light';
}

const themeListeners = new Set<() => void>();

function subscribeTheme(callback: () => void) {
  themeListeners.add(callback);
  const onChange = () => callback();
  window.addEventListener('storage', onChange);
  return () => {
    themeListeners.delete(callback);
    window.removeEventListener('storage', onChange);
  };
}

function getServerTheme(): Theme {
  return 'light';
}

/* ---------------- Background External Store ---------------- */
const BG_STORAGE_KEY = 'ppu-ui-background-v1';
const bgListeners = new Set<() => void>();
let bgCachedRaw: string | null = null;
let bgCachedValue: BackgroundSettings = DEFAULT_BACKGROUND_SETTINGS;

function readBackgroundSettings(): BackgroundSettings {
  if (typeof window === 'undefined') return DEFAULT_BACKGROUND_SETTINGS;
  try {
    const raw = window.localStorage.getItem(BG_STORAGE_KEY);
    if (raw === bgCachedRaw) return bgCachedValue;
    bgCachedRaw = raw;
    if (!raw) {
      bgCachedValue = DEFAULT_BACKGROUND_SETTINGS;
      return bgCachedValue;
    }
    const parsed = JSON.parse(raw) as Partial<BackgroundSettings>;
    bgCachedValue = {
      presetId:
        typeof parsed.presetId === 'string' && parsed.presetId
          ? parsed.presetId
          : DEFAULT_BACKGROUND_SETTINGS.presetId,
      customImage:
        typeof parsed.customImage === 'string' && parsed.customImage
          ? parsed.customImage
          : null,
      glassMode: parsed.glassMode === 'frosted' ? 'frosted' : 'crystal',
      ambientMotion:
        typeof parsed.ambientMotion === 'boolean' ? parsed.ambientMotion : true,
    };
    return bgCachedValue;
  } catch {
    return bgCachedValue;
  }
}

function writeBackgroundSettings(next: BackgroundSettings) {
  bgCachedValue = next;
  if (typeof window !== 'undefined') {
    try {
      const raw = JSON.stringify(next);
      window.localStorage.setItem(BG_STORAGE_KEY, raw);
      bgCachedRaw = raw;
    } catch {
      // Ignore quota errors (e.g., very large custom images)
    }
  }
  bgListeners.forEach((listener) => listener());
}

function subscribeBackground(callback: () => void) {
  bgListeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === BG_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    bgListeners.delete(callback);
    window.removeEventListener('storage', onStorage);
  };
}

function getServerBackgroundSettings(): BackgroundSettings {
  return DEFAULT_BACKGROUND_SETTINGS;
}

function BackgroundBackdrop({
  theme,
  settings,
  activePreset,
}: {
  theme: Theme;
  settings: BackgroundSettings;
  activePreset: BackgroundPreset;
}) {
  const isDark = theme === 'dark';
  const orbs = isDark ? activePreset.orbsDark : activePreset.orbsLight;
  const gradientBg = isDark
    ? activePreset.darkBackground
    : activePreset.lightBackground;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-all duration-500"
      style={{
        background: gradientBg,
      }}
    >
      {/* Optional Custom Background Image */}
      {settings.customImage && (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-500"
          style={{
            backgroundImage: `url("${settings.customImage.replace(/"/g, '\\"')}")`,
          }}
        />
      )}

      {/* Subtle pastel tint veil over custom image so pastel-blue readability stays crisp */}
      {settings.customImage && (
        <div
          className={cn(
            'absolute inset-0 transition-colors duration-300',
            isDark
              ? 'bg-gradient-to-br from-[#091326]/68 via-[#102447]/52 to-[#0b1830]/68'
              : 'bg-gradient-to-br from-[#dbeeff]/55 via-[#eef6ff]/42 to-[#cde4ff]/52'
          )}
        />
      )}

      {/* Decorative diagonal sunlight beam + ambient pastel glass orbs */}
      {!settings.customImage && (
        <>
          <div
            className="absolute -left-24 -top-24 h-[30rem] w-[30rem] rounded-full opacity-55 blur-3xl transition-colors duration-700"
            style={{
              background: orbs[0],
              animation: settings.ambientMotion
                ? 'orb-float-slow 18s ease-in-out infinite'
                : 'none',
            }}
          />
          <div
            className="absolute -bottom-28 right-[-6rem] h-[34rem] w-[34rem] rounded-full opacity-50 blur-3xl transition-colors duration-700"
            style={{
              background: orbs[1],
              animation: settings.ambientMotion
                ? 'orb-float-reverse 22s ease-in-out infinite'
                : 'none',
            }}
          />
          <div
            className="absolute left-[42%] top-[36%] h-[22rem] w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-35 blur-3xl transition-colors duration-700"
            style={{
              background: orbs[2],
              animation: settings.ambientMotion
                ? 'orb-float-slow 24s ease-in-out infinite'
                : 'none',
            }}
          />
          {/* Soft architectural diagonal light sheen */}
          <div
            className="absolute inset-0 opacity-45"
            style={{
              background: isDark
                ? 'linear-gradient(118deg, transparent 22%, rgba(147, 197, 253, 0.08) 44%, rgba(255, 255, 255, 0.04) 52%, transparent 72%)'
                : 'linear-gradient(118deg, transparent 20%, rgba(255, 255, 255, 0.45) 45%, rgba(255, 255, 255, 0.12) 56%, transparent 74%)',
            }}
          />
        </>
      )}
    </div>
  );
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

  const bgSettings = useSyncExternalStore(
    subscribeBackground,
    readBackgroundSettings,
    getServerBackgroundSettings
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmOptions | null>(null);
  const confirmResolverRef = useRef<((value: boolean) => void) | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.glass = bgSettings.glassMode;
  }, [bgSettings.glassMode]);

  const toggleTheme = useCallback(() => {
    const next: Theme = getPreferredTheme() === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    themeListeners.forEach((listener) => listener());
  }, []);

  const activePreset = useMemo(
    () => findBackgroundPreset(bgSettings.presetId),
    [bgSettings.presetId]
  );

  const presetIndex = useMemo(() => {
    const idx = BACKGROUND_PRESETS.findIndex(
      (p) => p.id === activePreset.id
    );
    return idx >= 0 ? idx : 0;
  }, [activePreset.id]);

  const setPreset = useCallback((presetId: string) => {
    const current = readBackgroundSettings();
    writeBackgroundSettings({
      ...current,
      presetId,
      customImage: null,
    });
  }, []);

  const cyclePreset = useCallback((direction: 1 | -1) => {
    const current = readBackgroundSettings();
    const currentIdx = BACKGROUND_PRESETS.findIndex(
      (p) => p.id === current.presetId
    );
    const safeIdx = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx =
      (safeIdx + direction + BACKGROUND_PRESETS.length) %
      BACKGROUND_PRESETS.length;
    writeBackgroundSettings({
      ...current,
      presetId: BACKGROUND_PRESETS[nextIdx].id,
      customImage: null,
    });
  }, []);

  const setCustomImage = useCallback((imageUrl: string | null) => {
    const current = readBackgroundSettings();
    writeBackgroundSettings({
      ...current,
      customImage: imageUrl,
    });
  }, []);

  const setGlassMode = useCallback((mode: GlassStyleMode) => {
    const current = readBackgroundSettings();
    writeBackgroundSettings({
      ...current,
      glassMode: mode,
    });
  }, []);

  const toggleGlassMode = useCallback(() => {
    const current = readBackgroundSettings();
    writeBackgroundSettings({
      ...current,
      glassMode: current.glassMode === 'crystal' ? 'frosted' : 'crystal',
    });
  }, []);

  const toggleAmbientMotion = useCallback(() => {
    const current = readBackgroundSettings();
    writeBackgroundSettings({
      ...current,
      ambientMotion: !current.ambientMotion,
    });
  }, []);

  const resetBackground = useCallback(() => {
    writeBackgroundSettings(DEFAULT_BACKGROUND_SETTINGS);
  }, []);

  const backgroundValue = useMemo<BackgroundContextValue>(
    () => ({
      settings: bgSettings,
      activePreset,
      presets: BACKGROUND_PRESETS,
      presetIndex,
      setPreset,
      cyclePreset,
      setCustomImage,
      setGlassMode,
      toggleGlassMode,
      toggleAmbientMotion,
      resetBackground,
    }),
    [
      bgSettings,
      activePreset,
      presetIndex,
      setPreset,
      cyclePreset,
      setCustomImage,
      setGlassMode,
      toggleGlassMode,
      toggleAmbientMotion,
      resetBackground,
    ]
  );

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    setConfirmState(options);
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
    });
  }, []);

  const resolveConfirm = useCallback((accepted: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmState(null);
    resolver?.(accepted);
  }, []);

  useEffect(() => {
    if (!confirmState) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resolveConfirm(false);
    };
    document.addEventListener('keydown', handleEsc);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleEsc);
      document.body.style.overflow = prevOverflow;
    };
  }, [confirmState, resolveConfirm]);

  const confirmVariant = confirmState?.variant ?? 'danger';
  const ConfirmIcon =
    confirmVariant === 'danger'
      ? Trash2
      : confirmVariant === 'warning'
      ? AlertTriangle
      : Info;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeContext.Provider value={{ theme, toggleTheme }}>
        <BackgroundContext.Provider value={backgroundValue}>
          <ToastContext.Provider value={{ showToast }}>
            <ConfirmContext.Provider value={confirm}>
              {/* Live Customizable Full-Screen Background */}
              <BackgroundBackdrop
                theme={theme}
                settings={bgSettings}
                activePreset={activePreset}
              />

              {/* Floating App Layer */}
              <div className="relative z-10 min-h-screen">{children}</div>

              {/* Global Confirmation Dialog */}
              {confirmState && (
                <div
                  role="alertdialog"
                  aria-modal="true"
                  aria-labelledby="confirm-dialog-title"
                  aria-describedby="confirm-dialog-desc"
                  className="animate-dialog-backdrop fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-md sm:items-center sm:p-4"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) resolveConfirm(false);
                  }}
                >
                  <div className="animate-dialog-card glass-modal relative w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl">
                    {/* Top Accent Bar */}
                    <div
                      className={cn(
                        'h-1.5 w-full',
                        confirmVariant === 'danger'
                          ? 'bg-gradient-to-r from-rose-500 via-red-500 to-rose-400'
                          : confirmVariant === 'warning'
                          ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-400'
                          : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-sky-400'
                      )}
                    />

                    {/* Mobile Grab Handle */}
                    <div className="flex justify-center pt-2.5 sm:hidden">
                      <div className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
                    </div>

                    {/* Close Button */}
                    <button
                      type="button"
                      onClick={() => resolveConfirm(false)}
                      className="absolute right-3.5 top-4 rounded-xl p-1.5 text-[var(--text-muted)] transition hover:bg-white/50 hover:text-[var(--text-primary)] dark:hover:bg-slate-800/70"
                      aria-label="Tutup konfirmasi"
                    >
                      <X className="h-4 w-4" />
                    </button>

                    {/* Body */}
                    <div className="px-5 pb-5 pt-5 text-center sm:px-6 sm:pt-6">
                      <div className="mx-auto mb-4 flex items-center justify-center">
                        <div
                          className={cn(
                            'flex h-14 w-14 items-center justify-center rounded-2xl ring-8',
                            confirmVariant === 'danger'
                              ? 'bg-rose-100 text-rose-600 ring-rose-50 dark:bg-rose-950/80 dark:text-rose-400 dark:ring-rose-950/35'
                              : confirmVariant === 'warning'
                              ? 'bg-amber-100 text-amber-600 ring-amber-50 dark:bg-amber-950/80 dark:text-amber-400 dark:ring-amber-950/35'
                              : 'bg-blue-100 text-blue-600 ring-blue-50 dark:bg-blue-950/80 dark:text-blue-400 dark:ring-blue-950/35'
                          )}
                        >
                          <ConfirmIcon className="h-7 w-7" />
                        </div>
                      </div>

                      <h3
                        id="confirm-dialog-title"
                        className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
                      >
                        {confirmState.title}
                      </h3>

                      <p
                        id="confirm-dialog-desc"
                        className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm"
                      >
                        {confirmState.description}
                      </p>

                      {confirmState.details && (
                        <div
                          className={cn(
                            'mt-3.5 rounded-xl border px-3.5 py-2.5 text-left text-[11px] leading-relaxed',
                            confirmVariant === 'danger'
                              ? 'border-rose-200/80 bg-rose-50/70 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-300'
                              : confirmVariant === 'warning'
                              ? 'border-amber-200/80 bg-amber-50/70 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'border-blue-200/80 bg-blue-50/70 text-blue-700 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-300'
                          )}
                        >
                          {confirmState.details}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-col-reverse gap-2.5 border-t border-[var(--border-color)] bg-[var(--bg-page)]/50 px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6 sm:pb-4">
                      <button
                        type="button"
                        onClick={() => resolveConfirm(false)}
                        className="glass-pill inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] active:scale-[0.98] sm:w-auto sm:min-w-[100px]"
                      >
                        {confirmState.cancelLabel || 'Batal'}
                      </button>
                      <button
                        type="button"
                        autoFocus
                        onClick={() => resolveConfirm(true)}
                        className={cn(
                          'inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-md transition active:scale-[0.98] sm:w-auto sm:min-w-[130px]',
                          confirmVariant === 'danger'
                            ? 'bg-gradient-to-r from-rose-600 to-red-600 shadow-rose-500/25 hover:from-rose-700 hover:to-red-700'
                            : confirmVariant === 'warning'
                            ? 'bg-gradient-to-r from-amber-500 to-orange-500 shadow-amber-500/25 hover:from-amber-600 hover:to-orange-600'
                            : 'bg-gradient-to-r from-blue-600 to-indigo-600 shadow-blue-500/25 hover:from-blue-700 hover:to-indigo-700'
                        )}
                      >
                        {confirmVariant === 'danger' ? (
                          <Trash2 className="h-3.5 w-3.5" />
                        ) : confirmVariant === 'warning' ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>{confirmState.confirmLabel || 'Ya, Lanjutkan'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Beautified Glass Toast Alert Stack */}
              <div
                aria-live="polite"
                className="pointer-events-none fixed bottom-24 left-3 right-3 z-[120] flex flex-col gap-2.5 sm:left-auto sm:right-5 sm:w-[23rem] md:bottom-6"
              >
                {toasts.map((toast) => {
                  const meta = TOAST_META[toast.type];
                  const Icon = meta.icon;

                  return (
                    <div
                      key={toast.id}
                      role="status"
                      className={cn(
                        'animate-toast-in glass-modal pointer-events-auto relative overflow-hidden rounded-2xl border',
                        meta.borderCls
                      )}
                    >
                      <div className="flex items-start gap-3 px-3.5 py-3">
                        <div
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                            meta.iconBoxCls
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <p
                            className={cn(
                              'text-[11px] font-bold uppercase tracking-wider',
                              meta.titleCls
                            )}
                          >
                            {meta.label}
                          </p>
                          <p className="mt-0.5 text-xs leading-snug text-[var(--text-primary)]">
                            {toast.message}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => dismissToast(toast.id)}
                          className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-white/50 hover:text-[var(--text-primary)] dark:hover:bg-slate-800"
                          aria-label="Tutup notifikasi"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="h-1 w-full bg-slate-200/50 dark:bg-slate-800/70">
                        <div
                          className={cn(
                            'animate-toast-progress h-full w-full',
                            meta.progressCls
                          )}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </ConfirmContext.Provider>
          </ToastContext.Provider>
        </BackgroundContext.Provider>
      </ThemeContext.Provider>
    </QueryClientProvider>
  );
}
