// Opciones confirmadas explícitamente por Belén para Producto Elaborado.
// No se inventan opciones ficticias: cualquier otra presentación real se ingresa mediante "Otro (especificar)".
export const ELABORATED_PRODUCT_OPTIONS = [
  'Discos',
  'Mangas',
] as const;

export const MATERIAL_TYPE_OPTIONS = [
  'BOPP',
  'COEX',
  'Polipropileno',
  'Cristal',
  'Metalizado',
  'Perlado',
  'Mate',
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

export const getOrderElaboratedProduct = (order: any): string => {
  if (!order) return '';
  if (order.elaboratedProduct && String(order.elaboratedProduct).trim()) {
    return String(order.elaboratedProduct).trim();
  }
  const fromItems = (order.products || [])
    .map((p: any) => (p?.elaboratedProduct ? String(p.elaboratedProduct).trim() : ''))
    .filter(Boolean);
  if (fromItems.length > 0) {
    return Array.from(new Set(fromItems)).join(', ');
  }
  return '';
};

export const getOrderMaterialDisplay = (order: any): string => {
  if (!order) return '-';
  const parts: string[] = [];
  const catalogName = order.product?.name || order.products?.[0]?.product?.name;
  const matTypes = Array.from(
    new Set(
      (order.products || [])
        .map((p: any) => (p?.materialType ? String(p.materialType).trim() : ''))
        .filter(Boolean)
    )
  ).join(', ');
  const lamina = order.technicalSpec?.lamina ? String(order.technicalSpec.lamina).trim() : '';

  if (catalogName) parts.push(catalogName);
  if (matTypes && !parts.some((p) => p.toLowerCase().includes(matTypes.toLowerCase()))) {
    parts.push(matTypes);
  }
  if (!parts.length && lamina) parts.push(lamina);
  return parts.join(' · ') || '-';
};
