import type { ReactNode } from 'react';
import Animated from 'react-native-reanimated';

import { useEnter } from './useEnter';

// Fades and rises in on mount; list items pass their index for the stagger.
export function Enter({ index = 0, children }: { index?: number; children: ReactNode }) {
  const entering = useEnter(index);
  return <Animated.View style={entering}>{children}</Animated.View>;
}
