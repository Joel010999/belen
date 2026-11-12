export const USER_BADGE_PALETTE: string[] = [
  '#2563eb', // Azul
  '#047857', // Esmeralda
  '#f59e0b', // Ambar
  '#dc2626', // Rojo
  '#7c3aed', // Violeta
  '#06b6d4', // Cian
  '#db2777', // Magenta
  '#84cc16', // Lima
  '#f97316', // Naranja
  '#0e7490', // Petroleo
  '#4f46e5', // Indigo
  '#be123c', // Bordo
  '#14b8a6', // Turquesa
  '#9333ea', // Purpura
  '#eab308', // Dorado
  '#38bdf8', // Celeste
];

export const normalizeHexColor = (color?: string | null): string | null => {
  if (!color || typeof color !== 'string') return null;
  const trimmed = color.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/i.test(trimmed) ? trimmed : null;
};

const hslToHex = (h: number, s: number, l: number): string => {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lNorm - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toLowerCase();
};

export const pickAvailableBadgeColor = (usedColors: Iterable<string | null | undefined>, seedOffset = 0): string => {
  const usedSet = new Set<string>();
  for (const c of usedColors) {
    const normalized = normalizeHexColor(c);
    if (normalized) usedSet.add(normalized);
  }

  for (const paletteColor of USER_BADGE_PALETTE) {
    if (!usedSet.has(paletteColor.toLowerCase())) {
      return paletteColor;
    }
  }

  // Fallback for >16 users: deterministic golden-angle hue generation avoiding already-used colors
  for (let attempt = 0; attempt < 360; attempt++) {
    const index = USER_BADGE_PALETTE.length + seedOffset + attempt;
    const hue = Math.round((index * 137.508) % 360);
    const lightness = attempt % 2 === 0 ? 42 : 62;
    const candidate = hslToHex(hue, 74, lightness);
    if (!usedSet.has(candidate)) {
      return candidate;
    }
  }

  return USER_BADGE_PALETTE[seedOffset % USER_BADGE_PALETTE.length];
};

