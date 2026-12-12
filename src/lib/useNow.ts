import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

const TICK_MS = 30_000;

// The current time, refreshed when the screen gains focus and every 30 s while
// it stays focused. null until the first client effect, so static rendering
// and hydration never depend on the clock.
export function useNow(): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
      const timer = setInterval(() => setNow(new Date()), TICK_MS);
      return () => clearInterval(timer);
    }, []),
  );
  return now;
}
