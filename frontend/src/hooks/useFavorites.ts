import { useCallback, useState } from 'react';

const STORAGE_KEY = 'randoatlas:favorites:v1';

function readFavorites(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function useFavorites() {
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => readFavorites());

  const toggleFavorite = useCallback((routeId: string) => {
    setFavoriteIds((prev) => {
      const exists = prev.includes(routeId);
      const next = exists ? prev.filter((id) => id !== routeId) : [...prev, routeId];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const isFavorite = useCallback(
    (routeId: string) => favoriteIds.includes(routeId),
    [favoriteIds],
  );

  return { favoriteIds, toggleFavorite, isFavorite };
}
