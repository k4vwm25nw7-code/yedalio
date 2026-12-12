/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CARD_NAME_FONT_SIZE,
  HERO_NAME_FONT_SIZE,
} from '../../src/components/expand.ts';
import { avatarGradients, colors, tutorCardNameFontSize, tutorHeroNameFontSize } from '../../src/components/theme.ts';

// WCAG 2.x relative luminance and contrast ratio.
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const AA = 4.5;

describe('theme contrast (WCAG AA, 4.5:1)', () => {
  const textColors = ['text', 'muted', 'primary', 'success', 'warning', 'danger', 'info'] as const;
  for (const name of textColors) {
    for (const bg of ['background', 'surface'] as const) {
      it(`${name} on ${bg}`, () => {
        const ratio = contrast(colors[name], colors[bg]);
        assert.ok(ratio >= AA, `${name} ${colors[name]} on ${bg} ${colors[bg]}: ${ratio.toFixed(2)}`);
      });
    }
  }

  const fills = ['primary', 'brandDeep', 'brandMid', 'success', 'warning', 'danger', 'info'] as const;
  for (const name of fills) {
    it(`onPrimary on ${name}`, () => {
      const ratio = contrast(colors.onPrimary, colors[name]);
      assert.ok(ratio >= AA, `white on ${name} ${colors[name]}: ${ratio.toFixed(2)}`);
    });
  }

  avatarGradients.forEach((stops, i) => {
    for (const stop of stops) {
      it(`monogram initials on avatar gradient ${i} stop ${stop}`, () => {
        const ratio = contrast(colors.onPrimary, stop);
        assert.ok(ratio >= AA, `white on ${stop}: ${ratio.toFixed(2)}`);
      });
    }
  });

  it('background is white', () => {
    assert.equal(colors.background, '#FFFFFF');
    assert.equal(colors.onPrimary, '#FFFFFF');
  });

  it('tutor expand name font sizes match expand constants', () => {
    assert.equal(tutorCardNameFontSize, CARD_NAME_FONT_SIZE);
    assert.equal(tutorHeroNameFontSize, HERO_NAME_FONT_SIZE);
  });
});
