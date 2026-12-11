/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  canTransition,
  filterTutors,
  LEVELS,
  parseDateTime,
  REGIONS,
  SUBJECTS,
  normalizePaymentUrl,
  validateBooking,
  type Tutor,
} from '../../src/lib/domain.ts';

function tutor(over: Partial<Tutor> & { id: string }): Tutor {
  return {
    display_name: over.id,
    photo_url: null,
    bio: '',
    subjects: [],
    levels: [],
    regions: [],
    online: false,
    in_person: false,
    price_ils: 100,
    status: 'approved',
    is_demo: false,
    ...over,
  };
}

const tutors = [
  tutor({ id: 'a', regions: ['צפון'], levels: ['יסודי'], subjects: ['מתמטיקה'], online: true, price_ils: 80 }),
  tutor({ id: 'b', regions: ['מרכז'], levels: ['בגרויות'], subjects: ['פיזיקה'], in_person: true, price_ils: 150 }),
  tutor({
    id: 'c',
    regions: ['צפון', 'חיפה'],
    levels: ['בגרויות', 'פסיכומטרי'],
    subjects: ['מתמטיקה', 'פסיכומטרי כמותי'],
    online: true,
    in_person: true,
    price_ils: 200,
  }),
];

const ids = (list: Tutor[]) => list.map((t) => t.id);

describe('constants', () => {
  it('has the 8 regions, 4 levels and 15 subjects from the spec', () => {
    assert.equal(REGIONS.length, 8);
    assert.equal(LEVELS.length, 4);
    assert.equal(SUBJECTS.length, 15);
  });
});

describe('filterTutors', () => {
  it('returns everyone with no filters', () => {
    assert.deepEqual(ids(filterTutors(tutors, {})), ['a', 'b', 'c']);
  });
  it('filters by region', () => {
    assert.deepEqual(ids(filterTutors(tutors, { region: 'צפון' })), ['a', 'c']);
    assert.deepEqual(ids(filterTutors(tutors, { region: 'דרום' })), []);
  });
  it('filters by level', () => {
    assert.deepEqual(ids(filterTutors(tutors, { level: 'בגרויות' })), ['b', 'c']);
  });
  it('filters by subject', () => {
    assert.deepEqual(ids(filterTutors(tutors, { subject: 'מתמטיקה' })), ['a', 'c']);
  });
  it('filters by online / in-person', () => {
    assert.deepEqual(ids(filterTutors(tutors, { mode: 'online' })), ['a', 'c']);
    assert.deepEqual(ids(filterTutors(tutors, { mode: 'in_person' })), ['b', 'c']);
  });
  it('filters by max price, inclusive', () => {
    assert.deepEqual(ids(filterTutors(tutors, { maxPrice: 150 })), ['a', 'b']);
    assert.deepEqual(ids(filterTutors(tutors, { maxPrice: 79 })), []);
  });
  it('combines filters', () => {
    assert.deepEqual(
      ids(filterTutors(tutors, { region: 'צפון', subject: 'מתמטיקה', mode: 'in_person', maxPrice: 250 })),
      ['c'],
    );
    assert.deepEqual(ids(filterTutors(tutors, { region: 'צפון', maxPrice: 100, level: 'בגרויות' })), []);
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
