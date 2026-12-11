/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  canTransition,
  LEVELS,
  parseDateTime,
  REGIONS,
  SUBJECTS,
  normalizePaymentUrl,
  parseMaxPrice,
  pgArrayLiteral,
  tutorQueryFilters,
  validateBooking,
} from '../../src/lib/domain.ts';

describe('constants', () => {
  it('has the 8 regions, 4 levels and 15 subjects from the spec', () => {
    assert.equal(REGIONS.length, 8);
    assert.equal(LEVELS.length, 4);
    assert.equal(SUBJECTS.length, 15);
  });
});

describe('pgArrayLiteral', () => {
  it('quotes every element', () => {
    assert.equal(pgArrayLiteral(['מתמטיקה']), '{"מתמטיקה"}');
    assert.equal(pgArrayLiteral(['תל אביב', 'a,b']), '{"תל אביב","a,b"}');
  });
  it('escapes quotes and backslashes', () => {
    assert.equal(pgArrayLiteral(['תנ"ך']), '{"תנ\\"ך"}');
    assert.equal(pgArrayLiteral(['a\\b']), '{"a\\\\b"}');
  });
});

describe('tutorQueryFilters', () => {
  it('returns no filters when nothing is selected', () => {
    assert.deepEqual(tutorQueryFilters({}), []);
  });
  it('uses array containment for region, level and subject', () => {
    assert.deepEqual(tutorQueryFilters({ region: 'תל אביב', level: 'בגרויות', subject: 'תנ"ך' }), [
      { column: 'regions', operator: 'cs', value: '{"תל אביב"}' },
      { column: 'levels', operator: 'cs', value: '{"בגרויות"}' },
      { column: 'subjects', operator: 'cs', value: '{"תנ\\"ך"}' },
    ]);
  });
  it('filters by teaching mode', () => {
    assert.deepEqual(tutorQueryFilters({ mode: 'online' }), [{ column: 'online', operator: 'eq', value: 'true' }]);
    assert.deepEqual(tutorQueryFilters({ mode: 'in_person' }), [
      { column: 'in_person', operator: 'eq', value: 'true' },
    ]);
  });
  it('caps the price inclusively', () => {
    assert.deepEqual(tutorQueryFilters({ maxPrice: 150 }), [{ column: 'price_ils', operator: 'lte', value: '150' }]);
  });
  it('combines all filters', () => {
    assert.equal(
      tutorQueryFilters({ region: 'צפון', level: 'יסודי', subject: 'מתמטיקה', mode: 'online', maxPrice: 1 }).length,
      5,
    );
  });
});

describe('parseMaxPrice', () => {
  it('converts positive limits to the equivalent PostgreSQL integer bound', () => {
    assert.equal(parseMaxPrice('150'), 150);
    assert.equal(parseMaxPrice(' 80 '), 80);
    assert.equal(parseMaxPrice('150.75'), 150);
    assert.equal(parseMaxPrice('0.5'), 0);
    assert.equal(parseMaxPrice('1e3'), 1000);
    assert.equal(parseMaxPrice('99999999999'), 2_147_483_647);
  });
  it('treats empty, nonpositive and invalid input as no limit', () => {
    for (const input of ['', '  ', '0', '-5', 'abc', 'Infinity', '1e999']) {
      assert.equal(parseMaxPrice(input), undefined, input);
    }
  });
});

describe('parseDateTime', () => {
  it('parses a valid local date and time', () => {
    assert.deepEqual(parseDateTime('2030-05-01', '17:30'), new Date(2030, 4, 1, 17, 30));
  });
  it('rejects malformed or impossible values', () => {
    assert.equal(parseDateTime('2030-02-30', '10:00'), null);
    assert.equal(parseDateTime('2030-05-01', '25:00'), null);
    assert.equal(parseDateTime('01/05/2030', '10:00'), null);
    assert.equal(parseDateTime('', ''), null);
  });
});

describe('validateBooking', () => {
  const now = new Date('2030-01-01T12:00:00Z');
  const future = new Date('2030-01-01T12:00:01Z');

  it('accepts a future date with a note', () => {
    assert.equal(validateBooking({ startsAt: future, note: 'שלום' }, now), null);
  });
  it('rejects past, now and missing dates', () => {
    assert.ok(validateBooking({ startsAt: new Date('2029-12-31T12:00:00Z'), note: 'x' }, now));
    assert.ok(validateBooking({ startsAt: now, note: 'x' }, now));
    assert.ok(validateBooking({ startsAt: null, note: 'x' }, now));
  });
  it('requires a note of 1 to 500 characters', () => {
    assert.ok(validateBooking({ startsAt: future, note: '' }, now));
    assert.ok(validateBooking({ startsAt: future, note: '   ' }, now));
    assert.equal(validateBooking({ startsAt: future, note: 'א'.repeat(500) }, now), null);
    assert.ok(validateBooking({ startsAt: future, note: 'א'.repeat(501) }, now));
  });
});

describe('normalizePaymentUrl', () => {
  it('accepts https PayBox and Bit links', () => {
    for (const url of [
      'https://payboxapp.com/abc',
      'https://links.payboxapp.com/xyz123',
      'https://bit.co.il/pay/1',
      'https://www.bit.co.il/x',
      'https://bitpay.co.il/app/me/abc',
      'https://www.bitpay.co.il/app/me/abc?x=1',
    ]) {
      assert.deepEqual(normalizePaymentUrl(url), { url }, url);
    }
  });
  it('normalizes uppercase scheme and host so the database check accepts it', () => {
    assert.deepEqual(normalizePaymentUrl(' HTTPS://PayBoxApp.com/Abc '), { url: 'https://payboxapp.com/Abc' });
  });
  it('rejects http, lookalike hosts, userinfo and backslash tricks', () => {
    for (const url of [
      'http://payboxapp.com/abc',
      'https://evilpaybox.com/abc',
      'https://evilpayboxapp.com/abc',
      'https://bit.co.il.evil.com/x',
      'https://payboxapp.com.evil.com/',
      'https://payboxapp.com@evil.com/',
      'https://user@payboxapp.com/',
      'https://evil.com\\.payboxapp.com/',
      'https://evil.com\\@payboxapp.com/',
      'https://example.com/?u=payboxapp.com',
      'javascript:alert(1)',
      'payboxapp.com/abc',
      '',
    ]) {
      assert.ok('error' in normalizePaymentUrl(url), url);
    }
  });
});

describe('canTransition', () => {
  it('allows only requested -> accepted/declined', () => {
    const statuses = ['requested', 'accepted', 'declined', 'cancelled'];
    const allowed = new Set(['requested>accepted', 'requested>declined']);
    for (const from of statuses) {
      for (const to of statuses) {
        assert.equal(canTransition(from, to), allowed.has(`${from}>${to}`), `${from}>${to}`);
      }
    }
    assert.equal(canTransition('constructor', 'accepted'), false);
  });
});
