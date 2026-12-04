import actionHosts from './action-hosts.json';
import Constants from 'expo-constants';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { extractAuthActionLink, safeIncomingPath, type AuthActionLinkTarget } from './linking';

let pending: AuthActionLinkTarget | null = null;
const revisions = { '/auth/verify-email': 0, '/auth/reset-password': 0 };
const listeners = new Set<() => void>();
function publish(value: AuthActionLinkTarget | null) {
  pending = value;
  for (const notify of listeners) notify();
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export function routeIncomingLink(path: string) {
  let target = extractAuthActionLink(path);
  if (target) {
    const scheme = Constants.expoConfig?.scheme;
    const url = new URL(path);
    if (
      typeof scheme !== 'string' ||
      !(url.protocol === 'https:'
        ? Object.entries(actionHosts).some(
            ([key, hosts]) => key === scheme && hosts.includes(url.hostname),
          )
        : url.protocol === scheme + ':')
    )
      target = null;
  }
  if (target) revisions[target.route]++;
  publish(target);
  return target?.route ?? safeIncomingPath(path);
}
export function useActionRevision(route: AuthActionLinkTarget['route']) {
  return useSyncExternalStore(
    subscribe,
    () => revisions[route],
    () => 0,
  );
}
export function useActionLink(route: AuthActionLinkTarget['route']) {
  const target = useSyncExternalStore(
    subscribe,
    () => (pending?.route === route ? pending : null),
    () => null,
  );
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && target && target === pending) publish(null);
      });
    };
  }, [target]);
  return target;
}
export function consumeAction(target: AuthActionLinkTarget) {
  if (pending !== target) return false;
  publish(null);
  return true;
}

let submitting: AuthActionLinkTarget | null = null;
export async function submitAction<T>(target: AuthActionLinkTarget, submit: () => Promise<T>) {
  if (pending !== target || submitting === target) return;
  submitting = target;
  try {
    const result = await submit();
    if (consumeAction(target)) return result;
  } finally {
    if (submitting === target) submitting = null;
  }
}
