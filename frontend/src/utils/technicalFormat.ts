export const MATERIAL_TYPE_OPTIONS = [
  'Cristal',
  'Metalizado',
  'Perlado',
  'Mate',
  'Polipropileno',
] as const;

export const LAMINA_MATERIAL_SUGGESTIONS = [
  'BOPP',
  'COEX',
  'Polipropileno',
  'Polietileno',
  'Poliéster',
  'Nylon',
] as const;

export const formatTacaSelection = (
  tacaRight?: string | null,
  tacaLeft?: string | null,
  emptyFallback = '-'
): string => {
  const hasRight = Boolean(tacaRight && String(tacaRight).trim());
  const hasLeft = Boolean(tacaLeft && String(tacaLeft).trim());
  if (hasRight && hasLeft) return 'Derecha e Izquierda (Ambas)';
  if (hasRight) return 'Derecha';
  if (hasLeft) return 'Izquierda';
  return emptyFallback;
};
