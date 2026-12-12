import { useSyncExternalStore } from 'react';

import { jerusalemDay } from './domain';

const subscribe = () => () => {};

// Today's Israel date on the client; null during static rendering and
// hydration, so the first client render matches the static HTML.
export function useToday(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => jerusalemDay(new Date()),
    () => null,
  );
}
