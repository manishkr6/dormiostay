import { lazy, type ComponentType } from 'react';

type RouteModule = { default: ComponentType };

// Lazy route whose chunk can be fetched before the first render. Once loaded it
// resolves synchronously, so React renders it without committing the route
// fallback (which would hold the page behind React's fallback reveal throttle).
function preloadableRoute(load: () => Promise<RouteModule>) {
  let loaded: RouteModule | null = null;
  let pending: Promise<RouteModule> | null = null;
  const preload = () => {
    pending ??= load().then(
      (module) => (loaded = module),
      (error: unknown) => {
        pending = null;
        throw error;
      },
    );
    return pending;
  };
  const Component = lazy(() =>
    loaded
      ? ({
          then: (resolve: (value: RouteModule) => void) => resolve(loaded!),
        } as Promise<RouteModule>)
      : preload(),
  );
  return { Component, preload };
}

export const routePreloadForTesting = { preloadableRoute };

const homeRoute = preloadableRoute(() =>
  import('../pages/public/HomePage').then((m) => ({ default: m.HomePage })),
);
const searchRoute = preloadableRoute(() =>
  import('../pages/public/SearchResultsPage').then((m) => ({ default: m.SearchResultsPage })),
);
export const initialRoutes = {
  HomePage: homeRoute.Component,
  SearchResultsPage: searchRoute.Component,
};

/** Fetch the entry route's chunk before the first render; never rejects. */
export function preloadInitialRoute(pathname: string): Promise<unknown> {
  const route =
    pathname === '/' ? homeRoute : pathname.replace(/\/+$/, '') === '/search' ? searchRoute : null;
  return route ? route.preload().catch(() => undefined) : Promise.resolve();
}

/** Longest the first render waits for the entry route chunk before showing the route fallback. */
export const INITIAL_ROUTE_WAIT_MS = 1500;

/**
 * Resolves once the entry route chunk settles or `timeoutMs` passes, whichever is first, and
 * never rejects. A stalled chunk then renders through the normal lazy path: the route fallback,
 * and the route error screen if the import finally fails. Lazy rendering reuses the pending
 * preload, so the chunk is requested once.
 */
export function waitForInitialRoute(
  pathname: string,
  timeoutMs = INITIAL_ROUTE_WAIT_MS,
): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    void preloadInitialRoute(pathname).then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
