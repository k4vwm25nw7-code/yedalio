import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CARD_NAME_FONT_SIZE,
  CARD_AVATAR_SIZE,
  clearExpandOrigin,
  EXPAND_ORIGIN_MAX_AGE_MS,
  flightAvatar,
  flightBetween,
  flightName,
  HERO_AVATAR_SIZE,
  HERO_NAME_FONT_SIZE,
  isRealRect,
  nameFontScale,
  peekExpandOrigin,
  setExpandOrigin,
  type Rect,
} from '../../src/components/expand.ts';

const tutor = {
  id: 't-expire',
  display_name: 'Test',
  photo_url: null,
  phone: null,
  email: null,
  whatsapp: null,
  subjects: [] as string[],
  levels: [] as string[],
  regions: [] as string[],
  online: true,
  in_person: false,
  price_ils: 100,
  status: 'approved' as const,
  bio: '',
  auto_confirm: false,
  cancel_window_hours: 24,
  min_notice_hours: 0,
  horizon_days: 30,
  buffer_min: 0,
  is_demo: false,
};

describe('isRealRect', () => {
  it('rejects null and zero-size rects', () => {
    assert.equal(isRealRect(null), false);
    assert.equal(isRealRect({ x: 10, y: 20, width: 0, height: 60 }), false);
    assert.equal(isRealRect({ x: 0, y: 0, width: 0, height: 0 }), false);
    assert.equal(isRealRect({ x: 0, y: 0, width: 60, height: 0 }), false);
  });

  it('accepts positive width and height', () => {
    assert.equal(isRealRect({ x: 297, y: 420, width: 60, height: 60 }), true);
  });
});

describe('peekExpandOrigin expiry', () => {
  it('ignores origins older than EXPAND_ORIGIN_MAX_AGE_MS', () => {
    clearExpandOrigin();
    const avatar: Rect = { x: 1, y: 2, width: 60, height: 60 };
    const name: Rect = { x: 1, y: 70, width: 100, height: 26 };
    setExpandOrigin({
      tutor,
      avatar,
      name,
      setAt: Date.now() - EXPAND_ORIGIN_MAX_AGE_MS - 1,
    });
    assert.equal(peekExpandOrigin(tutor.id), null);
    assert.equal(peekExpandOrigin(tutor.id), null);
  });

  it('returns fresh origins for matching tutor id', () => {
    clearExpandOrigin();
    const avatar: Rect = { x: 1, y: 2, width: 60, height: 60 };
    const name: Rect = { x: 1, y: 70, width: 100, height: 26 };
    setExpandOrigin({ tutor, avatar, name, setAt: Date.now() });
    const peeked = peekExpandOrigin(tutor.id);
    assert.ok(peeked);
    assert.equal(peeked!.avatar.x, avatar.x);
    clearExpandOrigin();
  });
});

describe('expand flight', () => {
  it('nameFontScale matches card heading / hero title font sizes', () => {
    assert.equal(nameFontScale(), CARD_NAME_FONT_SIZE / HERO_NAME_FONT_SIZE);
    assert.equal(nameFontScale(), 18 / 26);
  });

  it('flightName uses font scale and right-edge horizontal anchor', () => {
    const from: Rect = { x: 40, y: 100, width: 120, height: 26 };
    const to: Rect = { x: 130, y: 280, width: 90, height: 34 };
    const f = flightName(from, to);
    assert.equal(f.scale, nameFontScale());
    assert.equal(f.dx, from.x + from.width - (to.x + to.width));
    assert.equal(f.dy, from.y + from.height / 2 - (to.y + to.height / 2));
  });

  it('flightAvatar scales by rect width ratio', () => {
    const from: Rect = { x: 16, y: 200, width: CARD_AVATAR_SIZE, height: CARD_AVATAR_SIZE };
    const to: Rect = { x: 148, y: 120, width: HERO_AVATAR_SIZE, height: HERO_AVATAR_SIZE };
    const f = flightAvatar(from, to);
    assert.equal(f.scale, CARD_AVATAR_SIZE / HERO_AVATAR_SIZE);
    assert.equal(f.dx, from.x + from.width / 2 - (to.x + to.width / 2));
    assert.equal(f.dy, from.y + from.height / 2 - (to.y + to.height / 2));
  });

  it('flightBetween keeps centre alignment and width-based scale', () => {
    const from: Rect = { x: 0, y: 0, width: 40, height: 40 };
    const to: Rect = { x: 100, y: 50, width: 80, height: 80 };
    const f = flightBetween(from, to);
    assert.equal(f.scale, 0.5);
    assert.equal(f.dx, 20 - 140);
    assert.equal(f.dy, 20 - 90);
  });
});