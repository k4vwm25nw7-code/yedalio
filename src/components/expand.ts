import type { Tutor } from '@/lib/domain';

// Card -> profile "expand": the tapped card leaves the window rects of its
// avatar and name here; the profile flies its own avatar and name in from
// them. Nothing is stored for deep links, so those render without motion.

export type Rect = { x: number; y: number; width: number; height: number };
export type ExpandOrigin = { tutor: Tutor; avatar: Rect; name: Rect };

let origin: ExpandOrigin | null = null;

export function setExpandOrigin(next: ExpandOrigin) {
  origin = next;
}

// Read without consuming, so it is safe during render.
export function peekExpandOrigin(tutorId: string | undefined): ExpandOrigin | null {
  return origin && origin.tutor.id === tutorId ? origin : null;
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

// Transform that makes `to` look like `from`: centre offset plus uniform scale.
export type Flight = { dx: number; dy: number; scale: number };

export function flightBetween(from: Rect, to: Rect): Flight {
  return {
    dx: from.x + from.width / 2 - (to.x + to.width / 2),
    dy: from.y + from.height / 2 - (to.y + to.height / 2),
    scale: to.width > 0 ? from.width / to.width : 1,
  };
}
