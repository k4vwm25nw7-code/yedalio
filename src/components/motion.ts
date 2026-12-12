import { Easing, ReduceMotion, type WithSpringConfig, type WithTimingConfig } from 'react-native-reanimated';

// Motion tokens from DESIGN-DIRECTION.md. Every movement honours the system
// reduce-motion setting; screens swap movement for `crossfade` when it is on.
const system = ReduceMotion.System;

export const press = { damping: 18, stiffness: 320, reduceMotion: system } satisfies WithSpringConfig;
export const PRESS_SCALE = 0.97;

export const expand = { damping: 24, stiffness: 210, mass: 1, reduceMotion: system } satisfies WithSpringConfig;

export const sheet = { damping: 26, stiffness: 260, reduceMotion: system } satisfies WithSpringConfig;
export const SHEET_DISMISS_RATIO = 0.3;
export const SHEET_DISMISS_VELOCITY = 900;

export const enter = { duration: 420, easing: Easing.bezier(0.22, 1, 0.36, 1), reduceMotion: system } satisfies WithTimingConfig;
export const ENTER_RISE = 16;
export const ENTER_STAGGER = 45;
export const ENTER_MAX_STAGGERED = 8;

export const quick = { duration: 180, easing: Easing.bezier(0.33, 1, 0.68, 1), reduceMotion: system } satisfies WithTimingConfig;

// The reduce-motion replacement for movement: opacity only, so it always plays.
export const crossfade = { duration: 150, reduceMotion: ReduceMotion.Never } satisfies WithTimingConfig;

export const shimmer = { duration: 1200, easing: Easing.linear, reduceMotion: system } satisfies WithTimingConfig;

// Scroll-linked hero collapse; the scroll position is the clock (no easing).
export const COLLAPSE_DISTANCE = 160;
export const COLLAPSED_TITLE_SCALE = 0.62;
export const PARALLAX = 0.5;
