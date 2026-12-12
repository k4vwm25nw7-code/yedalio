/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  addDays,
  averageRating,
  busyWindow,
  canReview,
  canStudentCancel,
  canTransition,
  computeSlots,
  coverCrop,
  DOMAINS,
  formatIsraeliPhone,
  gridHours,
  isAllowedImageType,
  jerusalemDay,
  jerusalemParts,
  LEVELS,
  levelsOf,
  MUSIC_LEVELS,
  MUSIC_SUBJECTS,
  parseDay,
  parseTimeOfDay,
  REGIONS,
  SUBJECTS,
  subjectLevelError,
  subjectsOf,
  normalizeEmail,
  normalizeIsraeliPhone,
  normalizePaymentUrl,
  parseMaxPrice,
  pgArrayLiteral,
  slotCovered,
  tutorDomains,
  tutorQueryFilters,
  tutorShareUrl,
  validateBooking,
  validateSettings,
  weekdayOf,
  whatsappLink,
  zonedToUtc,
  type SlotInput,
} from '../../src/lib/domain.ts';

describe('constants', () => {
  it('has the 8 regions, 4 levels and 15 subjects from the spec', () => {
    assert.equal(REGIONS.length, 8);
    assert.equal(LEVELS.length, 4);
    assert.equal(SUBJECTS.length, 15);
  });
  it('adds 10 instruments, 3 music levels and two domains', () => {
    assert.deepEqual(MUSIC_SUBJECTS, [
      'גיטרה',
      'פסנתר',
      'שירה',
      'תופים',
      'כינור',
      'גיטרה בס',
      'יוקולילי',
      'סקסופון',
      'חליל',
      'תאוריה מוזיקלית',
    ]);
    assert.deepEqual(MUSIC_LEVELS, ['מתחילים', 'ממשיכים', 'מתקדמים']);
    assert.deepEqual(DOMAINS, { academic: 'לימודים', music: 'מוזיקה' });
    assert.equal(SUBJECTS.length, 15);
    assert.equal(LEVELS.length, 4);
  });
});

describe('domain vocabulary', () => {
  it('lists each domain on its own', () => {
    assert.deepEqual(subjectsOf('academic'), SUBJECTS);
    assert.deepEqual(subjectsOf('music'), MUSIC_SUBJECTS);
    assert.deepEqual(levelsOf('academic'), LEVELS);
    assert.deepEqual(levelsOf('music'), MUSIC_LEVELS);
  });
  it('reports the domains a tutor actually teaches', () => {
    assert.deepEqual(tutorDomains([]), []);
    assert.deepEqual(tutorDomains(['מתמטיקה']), ['academic']);
    assert.deepEqual(tutorDomains(['גיטרה']), ['music']);
    assert.deepEqual(tutorDomains(['גיטרה', 'מתמטיקה']), ['academic', 'music']);
    assert.deepEqual(tutorDomains(['לא קיים']), []);
    assert.deepEqual(tutorDomains(['לא קיים', 'פסנתר']), ['music']);
  });
  it('accepts a consistent academic, music or mixed selection', () => {
    assert.equal(subjectLevelError(['מתמטיקה'], ['בגרויות']), null);
    assert.equal(subjectLevelError(['גיטרה', 'יוקולילי'], ['מתחילים']), null);
    assert.equal(subjectLevelError(['מתמטיקה', 'פסנתר'], ['יסודי', 'מתקדמים']), null);
  });
  it('requires a subject, and only known subjects and levels', () => {
    assert.equal(subjectLevelError([], []), 'יש לבחור לפחות מקצוע אחד');
    assert.equal(subjectLevelError([], ['מתחילים']), 'יש לבחור לפחות מקצוע אחד');
    assert.equal(subjectLevelError(['גיטרה', 'לא קיים'], ['מתחילים']), 'יש מקצוע שאינו ברשימה');
    assert.equal(subjectLevelError(['פסנתר'], ['מתחילים', 'לא קיים']), 'יש שלב שאינו ברשימה');
  });
  it('requires a level for each taught domain and a subject for each chosen level', () => {
    assert.equal(subjectLevelError(['מתמטיקה'], []), 'יש לבחור לפחות שלב אחד');
    assert.equal(subjectLevelError(['גיטרה'], []), 'יש לבחור לפחות רמת נגינה אחת');
    assert.equal(subjectLevelError(['גיטרה'], ['יסודי']), 'יש לבחור לפחות רמת נגינה אחת');
    assert.equal(subjectLevelError(['מתמטיקה', 'פסנתר'], ['בגרויות']), 'יש לבחור לפחות רמת נגינה אחת');
    assert.equal(subjectLevelError(['גיטרה'], ['מתחילים', 'בגרויות']), 'נבחר שלב בלי מקצוע');
    assert.equal(subjectLevelError(['מתמטיקה'], ['בגרויות', 'מתקדמים']), 'נבחרה רמת נגינה בלי כלי נגינה');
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
  it('overlaps the domain subject list and combines with the other filters', () => {
    assert.deepEqual(tutorQueryFilters({ domain: 'music' }), [
      { column: 'subjects', operator: 'ov', value: pgArrayLiteral(MUSIC_SUBJECTS) },
    ]);
    assert.deepEqual(tutorQueryFilters({ domain: 'academic' }), [
      { column: 'subjects', operator: 'ov', value: pgArrayLiteral(SUBJECTS) },
    ]);
    const combined = tutorQueryFilters({
      domain: 'academic',
      region: 'צפון',
      level: 'יסודי',
      subject: 'מתמטיקה',
      mode: 'online',
      maxPrice: 1,
    });
    assert.deepEqual(
      combined.map((f) => [f.column, f.operator]),
      [
        ['subjects', 'ov'],
        ['regions', 'cs'],
        ['levels', 'cs'],
        ['subjects', 'cs'],
        ['online', 'eq'],
        ['price_ils', 'lte'],
      ],
    );
    assert.equal(combined[0].value, pgArrayLiteral(SUBJECTS));
    assert.equal(combined[3].value, pgArrayLiteral(['מתמטיקה']));
  });
});

describe('subject vocabulary migration', () => {
  const sql = readFileSync(
    new URL('../../supabase/migrations/0009_subject_level_vocabulary.sql', import.meta.url),
    'utf8',
  );

  function literals(constraint: string): string[] {
    const at = sql.indexOf(`constraint ${constraint}`);
    assert.ok(at >= 0, constraint);
    const arrayAt = sql.indexOf('array[', at);
    const end = sql.indexOf(']', arrayAt);
    assert.ok(arrayAt > at && end > arrayAt, constraint);
    return [...sql.slice(arrayAt, end).matchAll(/'([^']*)'/g)].map((match) => match[1]);
  }

  it('checks the same subjects and levels as domain.ts, and leaves RLS alone', () => {
    assert.deepEqual(literals('tutors_subjects_check'), [...SUBJECTS, ...MUSIC_SUBJECTS]);
    assert.deepEqual(literals('tutors_levels_check'), [...LEVELS, ...MUSIC_LEVELS]);
    assert.equal(/not valid/i.test(sql), false);
    assert.equal(/create policy|grant |enable row level security/i.test(sql), false);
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

describe('validateBooking', () => {
  it('accepts an empty or short note and rejects one over 500 characters', () => {
    assert.equal(validateBooking({ note: '' }), null);
    assert.equal(validateBooking({ note: 'א'.repeat(500) }), null);
    assert.ok(validateBooking({ note: 'א'.repeat(501) }));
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
  it('allows pending -> confirmed/declined/cancelled and confirmed -> cancelled only', () => {
    const statuses = ['pending', 'confirmed', 'declined', 'cancelled', 'requested', 'accepted'];
    const allowed = new Set(['pending>confirmed', 'pending>declined', 'pending>cancelled', 'confirmed>cancelled']);
    for (const from of statuses) {
      for (const to of statuses) {
        assert.equal(canTransition(from, to), allowed.has(`${from}>${to}`), `${from}>${to}`);
      }
    }
    assert.equal(canTransition('constructor', 'confirmed'), false);
  });
});

describe('Jerusalem time', () => {
  it('maps 16:00 to the right UTC instant across the March 2027 clock change', () => {
    assert.equal(zonedToUtc('2027-03-25', 16 * 60).toISOString(), '2027-03-25T14:00:00.000Z');
    assert.equal(zonedToUtc('2027-03-26', 16 * 60).toISOString(), '2027-03-26T13:00:00.000Z');
  });
  it('maps 16:00 to the right UTC instant across the October 2027 clock change', () => {
    assert.equal(zonedToUtc('2027-10-30', 16 * 60).toISOString(), '2027-10-30T13:00:00.000Z');
    assert.equal(zonedToUtc('2027-10-31', 16 * 60).toISOString(), '2027-10-31T14:00:00.000Z');
  });
  it('round-trips zonedToUtc and jerusalemParts on every grid time of a DST day', () => {
    for (const day of ['2027-03-26', '2027-10-31', '2027-01-15', '2027-07-15']) {
      for (let m = 6 * 60; m < 24 * 60; m += 15) {
        const p = jerusalemParts(zonedToUtc(day, m));
        assert.equal(p.day, day);
        assert.equal(p.hour * 60 + p.minute, m, `${day} ${m}`);
        assert.equal(p.weekday, weekdayOf(day));
      }
    }
  });
  it('maps 24:00 to midnight of the next day', () => {
    assert.equal(jerusalemDay(zonedToUtc('2027-03-26', 24 * 60)), '2027-03-27');
  });
  it('uses the Israeli calendar day, not the UTC one', () => {
    assert.equal(jerusalemDay(new Date('2027-01-14T22:30:00Z')), '2027-01-15');
  });
  it('adds days and finds weekdays (0 = Sunday)', () => {
    assert.equal(addDays('2027-02-27', 2), '2027-03-01');
    assert.equal(weekdayOf('2027-03-26'), 5);
    assert.equal(weekdayOf('2027-10-31'), 0);
  });
});

describe('parseTimeOfDay / parseDay', () => {
  it('accepts grid times between 06:00 and 24:00', () => {
    assert.equal(parseTimeOfDay('06:00'), 360);
    assert.equal(parseTimeOfDay(' 16:45 '), 1005);
    assert.equal(parseTimeOfDay('24:00'), 1440);
  });
  it('rejects off-grid, early, late and malformed times', () => {
    for (const t of ['05:45', '16:10', '24:15', '16:60', '1600', '', 'ab:cd']) assert.equal(parseTimeOfDay(t), null, t);
  });
  it('accepts real dates only', () => {
    assert.equal(parseDay('2027-02-28'), '2027-02-28');
    assert.equal(parseDay('2027-02-29'), null);
    assert.equal(parseDay('28/02/2027'), null);
  });
});

describe('validateSettings', () => {
  const ok = { buffer_min: 0, horizon_days: 30, min_notice_hours: 12, cancel_window_hours: 24, auto_confirm: false };
  it('accepts values inside the limits', () => {
    assert.equal(validateSettings(ok), null);
    assert.equal(validateSettings({ ...ok, buffer_min: 60, horizon_days: 1, min_notice_hours: 0, cancel_window_hours: 72 }), null);
  });
  it('rejects values outside the limits or fractional', () => {
    for (const bad of [{ buffer_min: 61 }, { horizon_days: 0 }, { min_notice_hours: 73 }, { cancel_window_hours: -1 }, { buffer_min: 7.5 }]) {
      assert.ok(validateSettings({ ...ok, ...bad }), JSON.stringify(bad));
    }
  });
});

describe('computeSlots', () => {
  // Sunday 2027-01-10, Israel is UTC+2. "now" is two days earlier.
  const day = '2027-01-10';
  const base: SlotInput = {
    day,
    now: new Date('2027-01-08T08:00:00Z'),
    lessonMinutes: 60,
    rules: [
      { weekday: 0, start_min: 16 * 60, end_min: 18 * 60 },
      { weekday: 0, start_min: 18 * 60 + 30, end_min: 20 * 60 },
      { weekday: 1, start_min: 9 * 60, end_min: 12 * 60 },
    ],
    timeOff: [],
    busy: [],
    settings: { buffer_min: 0, horizon_days: 30, min_notice_hours: 12 },
  };
  const local = (input: SlotInput) =>
    computeSlots(input).map((d) => {
      const p = jerusalemParts(d);
      return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
    });

  it('offers every 15 minutes in each range, with the break as a gap', () => {
    assert.deepEqual(local(base), ['16:00', '16:15', '16:30', '16:45', '17:00', '18:30', '18:45', '19:00']);
  });
  it('returns UTC instants', () => {
    assert.equal(computeSlots(base)[0].toISOString(), '2027-01-10T14:00:00.000Z');
  });
  it('drops a lesson too long to end inside a range', () => {
    assert.deepEqual(local({ ...base, lessonMinutes: 90 }), ['16:00', '16:15', '16:30', '18:30']);
    assert.deepEqual(local({ ...base, lessonMinutes: 180 }), []);
  });
  it('blocks a booking plus its buffer, and the buffer before it', () => {
    const busy = [{ start: '2027-01-10T14:30:00Z', end: '2027-01-10T15:45:00Z' }]; // 16:30-17:30 + 15 min buffer
    assert.deepEqual(local({ ...base, busy }), ['18:30', '18:45', '19:00']);
    const later = [{ start: '2027-01-10T15:15:00Z', end: '2027-01-10T16:00:00Z' }]; // 17:15-18:00
    assert.deepEqual(local({ ...base, busy: later }), ['16:00', '16:15', '18:30', '18:45', '19:00']);
    // With a 15-minute buffer a 16:15 lesson would block until 17:30 > 17:15.
    const withBuffer = { ...base, busy: later, settings: { ...base.settings, buffer_min: 15 } };
    assert.deepEqual(local(withBuffer), ['16:00', '18:30', '18:45', '19:00']);
  });
  it('lets a slot start exactly when a blocked range ends', () => {
    const busy = [{ start: '2027-01-10T14:00:00Z', end: '2027-01-10T15:00:00Z' }]; // 16:00-17:00
    assert.deepEqual(local({ ...base, busy }), ['17:00', '18:30', '18:45', '19:00']);
  });
  it('frees the slot of a cancelled or declined booking', () => {
    const busy = [
      { start: '2027-01-10T14:00:00Z', end: '2027-01-10T16:00:00Z', status: 'cancelled' as const },
      { start: '2027-01-10T16:30:00Z', end: '2027-01-10T17:30:00Z', status: 'declined' as const },
    ];
    assert.deepEqual(local({ ...base, busy }), local(base));
    const active = busy.map((b) => ({ ...b, status: 'confirmed' as const }));
    assert.deepEqual(local({ ...base, busy: active }), []);
  });
  it('returns nothing on a day off', () => {
    assert.deepEqual(local({ ...base, timeOff: [{ first_day: '2027-01-09', last_day: '2027-01-10' }] }), []);
    assert.equal(local({ ...base, timeOff: [{ first_day: '2027-01-11', last_day: '2027-01-12' }] }).length, 8);
  });
  it('stops at the horizon (today counts as day 0)', () => {
    assert.equal(local({ ...base, settings: { ...base.settings, horizon_days: 3 } }).length, 8);
    assert.deepEqual(local({ ...base, settings: { ...base.settings, horizon_days: 2 } }), []);
    assert.deepEqual(local({ ...base, now: new Date('2027-01-11T08:00:00Z') }), []);
  });
  it('enforces the minimum notice', () => {
    // 16:30 local = 14:30Z; 12 hours before is 02:30Z.
    assert.deepEqual(local({ ...base, now: new Date('2027-01-10T02:30:00Z') }), ['16:30', '16:45', '17:00', '18:30', '18:45', '19:00']);
    assert.deepEqual(local({ ...base, now: new Date('2027-01-10T02:31:00Z') }), ['16:45', '17:00', '18:30', '18:45', '19:00']);
  });
  it('uses the right UTC offset on both DST change days', () => {
    const rules = [0, 5].map((weekday) => ({ weekday, start_min: 16 * 60, end_min: 17 * 60 }));
    const march = computeSlots({ ...base, rules, day: '2027-03-26', now: new Date('2027-03-24T00:00:00Z') });
    assert.equal(march[0].toISOString(), '2027-03-26T13:00:00.000Z');
    const october = computeSlots({ ...base, rules, day: '2027-10-31', now: new Date('2027-10-29T00:00:00Z') });
    assert.equal(october[0].toISOString(), '2027-10-31T14:00:00.000Z');
  });
});

describe('busyWindow and slotCovered', () => {
  // 23:30 on 2027-03-24 in Israel (UTC+2) is already 2027-03-24; horizon 2 days.
  const now = new Date('2027-03-24T21:30:00Z');
  const settings = { horizon_days: 2, buffer_min: 15 };
  it('runs from now to the end of the last bookable day plus the buffer', () => {
    const w = busyWindow(now, settings);
    assert.equal(w.from, now.getTime());
    // Last day is 2027-03-25; it ends at 2027-03-26 00:00 Israel = 2027-03-25T22:00Z.
    assert.equal(new Date(w.to).toISOString(), '2027-03-25T22:15:00.000Z');
  });
  it('covers the last slot of the last day, including its buffer', () => {
    const w = busyWindow(now, settings);
    assert.equal(slotCovered(zonedToUtc('2027-03-25', 23 * 60), 60, 15, w), true);
    assert.equal(slotCovered(zonedToUtc('2027-03-25', 23 * 60), 60, 30, w), false);
  });
  it('after midnight a window loaded the day before does not cover the new last day', () => {
    const old = busyWindow(now, settings);
    const later = new Date('2027-03-24T22:05:00Z'); // 00:05 on 2027-03-25
    assert.equal(jerusalemDay(later), '2027-03-25');
    const newLastDaySlot = zonedToUtc('2027-03-26', 9 * 60);
    assert.equal(slotCovered(newLastDaySlot, 60, 15, old), false);
    assert.equal(slotCovered(newLastDaySlot, 60, 15, busyWindow(later, settings)), true);
  });
  it('does not cover slots that start before the window', () => {
    const w = busyWindow(now, settings);
    assert.equal(slotCovered(new Date(now.getTime() - 60_000), 30, 0, w), false);
  });
});

describe('gridHours', () => {
  it('is 06-24 when every lesson fits', () => {
    assert.deepEqual(gridHours([]), { first: 6, last: 24 });
    assert.deepEqual(gridHours([{ startMin: 6 * 60, minutes: 60 }, { startMin: 23 * 60, minutes: 60 }]), { first: 6, last: 24 });
  });
  it('widens for a migrated lesson before 06:00 or past midnight', () => {
    assert.deepEqual(gridHours([{ startMin: 4 * 60 + 30, minutes: 60 }]), { first: 4, last: 24 });
    assert.deepEqual(gridHours([{ startMin: 23 * 60 + 30, minutes: 60 }]), { first: 6, last: 25 });
  });
});

describe('canStudentCancel', () => {
  const startsAt = '2027-01-10T14:00:00Z';
  it('allows cancelling until the window starts', () => {
    assert.equal(canStudentCancel(startsAt, 24, new Date('2027-01-09T13:59:00Z')), true);
    assert.equal(canStudentCancel(startsAt, 24, new Date('2027-01-09T14:00:00Z')), false);
    assert.equal(canStudentCancel(startsAt, 24, new Date('2027-01-09T14:01:00Z')), false);
  });
  it('with a zero window allows cancelling until the lesson starts', () => {
    assert.equal(canStudentCancel(startsAt, 0, new Date('2027-01-10T13:59:00Z')), true);
    assert.equal(canStudentCancel(startsAt, 0, new Date('2027-01-10T14:00:00Z')), false);
  });
});

describe('canReview', () => {
  const now = new Date('2027-01-10T12:00:00Z');
  const past = '2027-01-10T11:00:00Z';
  const future = '2027-01-10T13:00:00Z';
  it('is true only for a confirmed lesson that has ended and was not reviewed', () => {
    assert.equal(canReview({ status: 'confirmed', ends_at: past }, false, now), true);
    assert.equal(canReview({ status: 'pending', ends_at: past }, false, now), false);
    assert.equal(canReview({ status: 'cancelled', ends_at: past }, false, now), false);
    assert.equal(canReview({ status: 'declined', ends_at: past }, false, now), false);
    assert.equal(canReview({ status: 'confirmed', ends_at: future }, false, now), false);
    assert.equal(canReview({ status: 'confirmed', ends_at: past }, true, now), false);
  });
});

describe('averageRating', () => {
  it('averages to one decimal and is null with no ratings', () => {
    assert.equal(averageRating([]), null);
    assert.equal(averageRating([5]), 5);
    assert.equal(averageRating([5, 4, 4]), 4.3);
    assert.equal(averageRating([1, 2]), 1.5);
  });
});

describe('tutorShareUrl', () => {
  it('builds a static-hosting link with the base path', () => {
    assert.equal(
      tutorShareUrl('https://k4vwm25nw7-code.github.io', '/mifgash', 'abc-123'),
      'https://k4vwm25nw7-code.github.io/mifgash/tutor?id=abc-123',
    );
  });
});

describe('normalizeIsraeliPhone', () => {
  it('accepts the local form with spaces and dashes, +9725 and 9725', () => {
    for (const input of ['0501234567', '050-1234567', '050 123 4567', ' 05-0123-4567 ', '+972501234567', '+972 50-123-4567', '972501234567']) {
      assert.deepEqual(normalizeIsraeliPhone(input), { phone: '+972501234567' }, input);
    }
    assert.deepEqual(normalizeIsraeliPhone('058-9876543'), { phone: '+972589876543' });
  });

  it('rejects landlines, wrong lengths, letters and foreign numbers', () => {
    for (const input of ['', '03-1234567', '02-6543210', '+97231234567', '050123456', '05012345678', '050-12a4567', '+15551234567', '+9720501234567', '0501234567x']) {
      assert.ok('error' in normalizeIsraeliPhone(input), input);
    }
  });
});

describe('formatIsraeliPhone and whatsappLink', () => {
  it('formats a stored number for display and for wa.me', () => {
    assert.equal(formatIsraeliPhone('+972501234567'), '050-1234567');
    assert.equal(whatsappLink('+972501234567'), 'https://wa.me/972501234567');
  });
});

describe('normalizeEmail', () => {
  it('trims valid addresses', () => {
    assert.deepEqual(normalizeEmail('  tutor@example.com '), { email: 'tutor@example.com' });
    assert.deepEqual(normalizeEmail('a.b+c@sub.example.co.il'), { email: 'a.b+c@sub.example.co.il' });
  });

  it('rejects malformed and over-long addresses', () => {
    for (const input of ['', 'tutor', 'tutor@', '@example.com', 'tutor@example', 'tu tor@example.com', 'a@b@c.com']) {
      assert.ok('error' in normalizeEmail(input), input);
    }
    assert.ok('error' in normalizeEmail(`${'a'.repeat(243)}@example.com`));
    assert.ok('email' in normalizeEmail(`${'a'.repeat(242)}@example.com`));
  });
});

describe('isAllowedImageType', () => {
  it('allows JPEG, PNG and WebP only', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp']) assert.ok(isAllowedImageType(t), t);
    for (const t of ['image/gif', 'image/svg+xml', 'image/heic', '', 'text/html']) assert.ok(!isAllowedImageType(t), t);
  });
});

describe('coverCrop', () => {
  it('takes the centred square', () => {
    assert.deepEqual(coverCrop(1600, 900), { sx: 350, sy: 0, size: 900 });
    assert.deepEqual(coverCrop(900, 1601), { sx: 0, sy: 350, size: 900 });
    assert.deepEqual(coverCrop(512, 512), { sx: 0, sy: 0, size: 512 });
  });
});
