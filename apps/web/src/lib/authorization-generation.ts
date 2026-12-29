import { observeSessionWrites } from './auth-api';

/**
 * Guards late async callbacks against a changed session (the T-28 generation pattern).
 *
 * The generation ends as soon as a session-changing request begins in this tab, and when another
 * tab changes the session. It deliberately does not end when a component unmounts: an owner can
 * leave a page and return in the same session, and an outstanding write must outlive that.
 * Comparing account ids is not enough either: signing out and back in to the same account yields
 * the same id.
 */
let generation = 0;
const endGeneration = () => {
  generation += 1;
};
observeSessionWrites((phase) => {
  if (phase === 'begin') endGeneration();
});
window.addEventListener('dormiostay-session-changed', endGeneration);

/** Returns a check that stays true only while the current session generation is in force. */
export function captureSessionGeneration(): () => boolean {
  const captured = generation;
  return () => generation === captured;
}
