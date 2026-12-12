import type { Tutor } from '@/lib/domain';

// Card -> profile "expand": the tapped card leaves the window rects of its
// avatar and name here; the profile flies its own avatar and name in from
// them. Nothing is stored for deep links, so those render without motion.

export type Rect = { x: number; y: number; width: number; height: number };
export type ExpandOrigin = { tutor: Tutor; avatar: Rect; name: Rect; setAt: number };

/** Press-in without navigation leaves a stale origin; peek drops these. */
export const EXPAND_ORIGIN_MAX_AGE_MS = 2000;

// Keep in sync with type.heading / type.title in theme.ts (tests assert parity).
export const CARD_NAME_FONT_SIZE = 18;
export const HERO_NAME_FONT_SIZE = 26;
export const CARD_AVATAR_SIZE = 60;
export const HERO_AVATAR_SIZE = 104;

let origin: ExpandOrigin | null = null;

export function setExpandOrigin(next: Omit<ExpandOrigin, 'setAt'> & { setAt?: number }) {
  origin = { ...next, setAt: next.setAt ?? Date.now() };
}

// Read without consuming, so it is safe during render.
export function peekExpandOrigin(tutorId: string | undefined): ExpandOrigin | null {
  if (!origin || origin.tutor.id !== tutorId) return null;
  if (Date.now() - origin.setAt > EXPAND_ORIGIN_MAX_AGE_MS) {
    origin = null;
    return null;
  }
  return origin;
}

export function clearExpandOrigin() {
  origin = null;
}

// Window rect (transforms included) of a mounted view, on web and native.
export function rectOf(node: { getBoundingClientRect(): Rect } | null): Rect | null {
  if (!node) return null;
  const { x, y, width, height } = node.getBoundingClientRect();
  return { x, y, width, height };
}

/** Reject pre-layout placeholders ({0,0,0,0}) and other empty measurement. */
export function isRealRect(r: Rect | null): r is Rect {
  return r !== null && r.width > 0 && r.height > 0;
}

// Transform that makes `to` look like `from`: centre offset plus uniform scale.
export type Flight = { dx: number; dy: number; scale: number };

export function nameFontScale(): number {
  return CARD_NAME_FONT_SIZE / HERO_NAME_FONT_SIZE;
}

export function flightBetween(from: Rect, to: Rect): Flight {
  return {
    dx: from.x + from.width / 2 - (to.x + to.width / 2),
    dy: from.y + from.height / 2 - (to.y + to.height / 2),
    scale: to.width > 0 ? from.width / to.width : 1,
  };
}

// Avatar: centre-aligned; scale from measured sizes (card avatar -> hero avatar).
export function flightAvatar(from: Rect, to: Rect): Flight {
  const scale =
    from.width > 0 && to.width > 0
      ? from.width / to.width
      : CARD_AVATAR_SIZE / HERO_AVATAR_SIZE;
  return {
    dx: from.x + from.width / 2 - (to.x + to.width / 2),
    dy: from.y + from.height / 2 - (to.y + to.height / 2),
    scale,
  };
}

// Name: font-size ratio (not container width); RTL start anchors on the right edge at p=0.
export function flightName(from: Rect, to: Rect): Flight {
  return {
    dx: from.x + from.width - (to.x + to.width),
    dy: from.y + from.height / 2 - (to.y + to.height / 2),
    scale: nameFontScale(),
  };
}