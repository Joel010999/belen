export function getContrastTextColor(hexColor?: string | null): string {
  if (!hexColor || typeof hexColor !== 'string') return '#ffffff';
  const cleaned = hexColor.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return '#ffffff';

  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;

  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

  // Compare WCAG contrast against #ffffff (L=1) vs #0f172a (L~0.008)
  const contrastWithWhite = (1 + 0.05) / (luminance + 0.05);
  const contrastWithDark = (luminance + 0.05) / (0.008 + 0.05);

  return contrastWithDark > contrastWithWhite ? '#0f172a' : '#ffffff';
}

