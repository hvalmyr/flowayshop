export type CategoryState = Readonly<{ id: string; parentId: string | null; enabled: boolean }>;
export type ProductState = Readonly<{ status: string; visible: boolean; categoryIds: readonly string[] }>;

export const initialCategories = Object.freeze([
  Object.freeze({ name: 'Новый год', handle: 'new-year', enabled: true }),
  Object.freeze({ name: 'Цветы в пачках', handle: 'flowers-in-packs', enabled: false }),
  Object.freeze({ name: 'Цветочные наборы', handle: 'flower-sets', enabled: false }),
  Object.freeze({ name: 'Интерьерные букеты', handle: 'interior-bouquets', enabled: false }),
  Object.freeze({ name: 'Композиции', handle: 'arrangements', enabled: false }),
  Object.freeze({ name: 'Наборы с кензаном', handle: 'kenzan-sets', enabled: false }),
  Object.freeze({ name: 'Аксессуары', handle: 'accessories', enabled: false })
]);

// A fail-closed policy over a complete, authoritative category snapshot.
// This helper alone is not an API or checkout authorization boundary.
export function availabilityPolicy(categories: readonly CategoryState[]) {
  const byId = new Map<string, CategoryState>();
  const ambiguous = new Set<string>();
  for (const category of categories) {
    if (byId.has(category.id)) ambiguous.add(category.id);
    byId.set(category.id, { ...category });
  }
  function active(id: string): boolean {
    const child = byId.get(id);
    if (!child || ambiguous.has(id) || child.enabled !== true) return false;
    if (child.parentId === null) return true;
    const parent = byId.get(child.parentId);
    return !!parent && !ambiguous.has(parent.id) && parent.id !== id &&
      parent.parentId === null && parent.enabled === true;
  }
  function visible(product: ProductState): boolean {
    return product.status === 'published' && product.visible === true && product.categoryIds.some(active);
  }
  return Object.freeze({ active, visible });
}
