import { notifyManager } from '@tanstack/react-query';

/**
 * Import this in a suite that renders React Query hooks. The library tells components about a result
 * from a zero-delay timer, which can fire between two steps of a test. React then warns that an
 * update was not wrapped in act(), more often on a busy machine. With the library's documented
 * scheduler hook the update follows the result at once, inside the step that produced it.
 */
notifyManager.setScheduler(queueMicrotask);
