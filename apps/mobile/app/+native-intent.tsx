import { routeIncomingLink } from '../src/lib/action-link';
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return routeIncomingLink(path);
}
