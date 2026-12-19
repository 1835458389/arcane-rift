import { HEROES } from './heroes';

const blobUrlCache = new Map<string, string>();
let preloadPromise: Promise<void> | null = null;

const LOBBY_BG_PATH = '/assets/sanctum-hero-bg.jpg';

export function resolveAssetUrl(path: string): string {
  if (!path || path.startsWith('data:') || path.startsWith('blob:') || /^https?:\/\//.test(path)) {
    return path;
  }
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  return path.startsWith('/') ? `${base}${path.slice(1)}` : `${base}${path}`;
}

export function getCachedAssetUrl(path: string): string {
  return blobUrlCache.get(path) ?? resolveAssetUrl(path);
}

export function preloadAllGameAssets(): Promise<void> {
  if (preloadPromise) return preloadPromise;
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    preloadPromise = Promise.resolve();
    return preloadPromise;
  }

  // Ensure initial CSS lobby background respects Vite BASE_URL (e.g. /arcane-rift/ on GitHub Pages)
  document.documentElement.style.setProperty('--lobby-bg', `url('${resolveAssetUrl(LOBBY_BG_PATH)}')`);

  const urls = [LOBBY_BG_PATH, ...HEROES.map((h) => h.portrait)];

  preloadPromise = Promise.all(
    urls.map(async (url) => {
      try {
        if (url.startsWith('data:')) {
          blobUrlCache.set(url, url);
          return;
        }
        const resolved = resolveAssetUrl(url);
        const res = await fetch(resolved, { cache: 'force-cache' });
        if (!res.ok) return;
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        blobUrlCache.set(url, objectUrl);
        if (url === LOBBY_BG_PATH) {
          document.documentElement.style.setProperty('--lobby-bg', `url('${objectUrl}')`);
        }
      } catch {
        // Fallback silently to direct URL
      }
    })
  ).then(() => undefined);

  return preloadPromise;
}
