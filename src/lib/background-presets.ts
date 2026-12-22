export interface BackgroundPreset {
  id: string;
  name: string;
  subtitle: string;
  /** CSS background string used in light mode */
  lightBackground: string;
  /** CSS background string used in dark mode */
  darkBackground: string;
  /** Swatch preview gradient for picker thumbnails */
  swatch: string;
  /** Decorative orb colors (light mode) */
  orbsLight: [string, string, string];
  /** Decorative orb colors (dark mode) */
  orbsDark: [string, string, string];
}

export const DEFAULT_BACKGROUND_ID = 'pastel-sky';

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'pastel-sky',
    name: 'Pastel Sky',
    subtitle: 'Biru langit lembut & awan kaca',
    lightBackground:
      'radial-gradient(circle at 14% 18%, #cbe4ff 0%, transparent 48%), radial-gradient(circle at 86% 16%, #d9e8ff 0%, transparent 44%), radial-gradient(circle at 74% 84%, #b9dcff 0%, transparent 50%), linear-gradient(135deg, #e9f4ff 0%, #dbeeff 48%, #edf5ff 100%)',
    darkBackground:
      'radial-gradient(circle at 16% 18%, rgba(56, 130, 246, 0.34) 0%, transparent 48%), radial-gradient(circle at 84% 20%, rgba(96, 165, 250, 0.25) 0%, transparent 46%), radial-gradient(circle at 72% 84%, rgba(37, 99, 235, 0.3) 0%, transparent 52%), linear-gradient(135deg, #091326 0%, #0f1f3d 52%, #0a162d 100%)',
    swatch: 'linear-gradient(135deg, #bfdbfe 0%, #dbeafe 50%, #93c5fd 100%)',
    orbsLight: ['#93c5fd', '#bae6fd', '#c7d2fe'],
    orbsDark: ['#2563eb', '#38bdf8', '#4f46e5'],
  },
  {
    id: 'sunlit-frost',
    name: 'Sunlit Frost',
    subtitle: 'Cahaya diagonal & kabut biru es',
    lightBackground:
      'linear-gradient(122deg, #c5defc 0%, #e4f0ff 36%, #f4f9ff 54%, #cce2fc 78%, #b6d5fa 100%)',
    darkBackground:
      'linear-gradient(122deg, #071121 0%, #122546 38%, #1a3663 54%, #0f2140 78%, #071120 100%)',
    swatch: 'linear-gradient(122deg, #93c5fd 0%, #eff6ff 52%, #bfdbfe 100%)',
    orbsLight: ['#7dd3fc', '#bfdbfe', '#e0f2fe'],
    orbsDark: ['#1d4ed8', '#0284c7', '#3b82f6'],
  },
  {
    id: 'ocean-mist',
    name: 'Ocean Mist',
    subtitle: 'Gradasi biru laut & aqua pastel',
    lightBackground:
      'radial-gradient(circle at 18% 82%, #a5e3f8 0%, transparent 50%), radial-gradient(circle at 82% 20%, #b8d8ff 0%, transparent 48%), linear-gradient(145deg, #dcf3ff 0%, #cde8ff 46%, #e1f6ff 100%)',
    darkBackground:
      'radial-gradient(circle at 18% 82%, rgba(14, 165, 233, 0.28) 0%, transparent 52%), radial-gradient(circle at 82% 20%, rgba(59, 130, 246, 0.3) 0%, transparent 48%), linear-gradient(145deg, #071726 0%, #0b243b 50%, #091b30 100%)',
    swatch: 'linear-gradient(145deg, #7dd3fc 0%, #bae6fd 50%, #93c5fd 100%)',
    orbsLight: ['#67e8f9', '#93c5fd', '#7dd3fc'],
    orbsDark: ['#0891b2', '#2563eb', '#0ea5e9'],
  },
  {
    id: 'cotton-periwinkle',
    name: 'Periwinkle Cloud',
    subtitle: 'Biru periwinkle & lavender halus',
    lightBackground:
      'radial-gradient(circle at 20% 24%, #c7d8ff 0%, transparent 46%), radial-gradient(circle at 80% 78%, #d7ccff 0%, transparent 48%), radial-gradient(circle at 52% 48%, #e2eeff 0%, transparent 55%), linear-gradient(135deg, #e8efff 0%, #dfe8ff 52%, #eceeff 100%)',
    darkBackground:
      'radial-gradient(circle at 20% 24%, rgba(99, 102, 241, 0.3) 0%, transparent 48%), radial-gradient(circle at 80% 78%, rgba(139, 92, 246, 0.26) 0%, transparent 50%), linear-gradient(135deg, #0c1228 0%, #151c3d 52%, #0e1633 100%)',
    swatch: 'linear-gradient(135deg, #a5b4fc 0%, #dbeafe 55%, #c4b5fd 100%)',
    orbsLight: ['#a5b4fc', '#93c5fd', '#c4b5fd'],
    orbsDark: ['#4f46e5', '#3b82f6', '#7c3aed'],
  },
  {
    id: 'arctic-studio',
    name: 'Arctic Studio',
    subtitle: 'Minimalis biru pucat & cahaya studio',
    lightBackground:
      'radial-gradient(circle at 50% 0%, #ffffff 0%, transparent 52%), radial-gradient(circle at 12% 90%, #cfe4ff 0%, transparent 45%), radial-gradient(circle at 90% 88%, #d6e9ff 0%, transparent 45%), linear-gradient(180deg, #eff6ff 0%, #dfeeff 100%)',
    darkBackground:
      'radial-gradient(circle at 50% 0%, rgba(147, 197, 253, 0.16) 0%, transparent 50%), radial-gradient(circle at 12% 90%, rgba(30, 64, 175, 0.3) 0%, transparent 45%), linear-gradient(180deg, #0b1324 0%, #111f38 100%)',
    swatch: 'linear-gradient(180deg, #f8fbff 0%, #dbeafe 55%, #bfdbfe 100%)',
    orbsLight: ['#dbeafe', '#bae6fd', '#e2e8f0'],
    orbsDark: ['#334155', '#1d4ed8', '#0ea5e9'],
  },
  {
    id: 'aurora-breeze',
    name: 'Aurora Breeze',
    subtitle: 'Biru pastel berpadu mint segar',
    lightBackground:
      'radial-gradient(circle at 15% 22%, #b5e4ff 0%, transparent 48%), radial-gradient(circle at 86% 24%, #bdf3e8 0%, transparent 46%), radial-gradient(circle at 55% 86%, #c6dcff 0%, transparent 50%), linear-gradient(135deg, #e5f6ff 0%, #dff2ff 50%, #e4f8f5 100%)',
    darkBackground:
      'radial-gradient(circle at 15% 22%, rgba(56, 189, 248, 0.28) 0%, transparent 48%), radial-gradient(circle at 86% 24%, rgba(45, 212, 191, 0.22) 0%, transparent 46%), radial-gradient(circle at 55% 86%, rgba(59, 130, 246, 0.28) 0%, transparent 50%), linear-gradient(135deg, #071624 0%, #0b2236 50%, #081e2b 100%)',
    swatch: 'linear-gradient(135deg, #93c5fd 0%, #a5f3fc 52%, #99f6e4 100%)',
    orbsLight: ['#7dd3fc', '#99f6e4', '#93c5fd'],
    orbsDark: ['#0284c7', '#0d9488', '#2563eb'],
  },
];

export type GlassStyleMode = 'crystal' | 'frosted';

export interface BackgroundSettings {
  presetId: string;
  customImage: string | null;
  glassMode: GlassStyleMode;
  ambientMotion: boolean;
}

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  presetId: DEFAULT_BACKGROUND_ID,
  customImage: null,
  glassMode: 'crystal',
  ambientMotion: true,
};

export function findBackgroundPreset(id: string): BackgroundPreset {
  return (
    BACKGROUND_PRESETS.find((preset) => preset.id === id) ??
    BACKGROUND_PRESETS[0]
  );
}
