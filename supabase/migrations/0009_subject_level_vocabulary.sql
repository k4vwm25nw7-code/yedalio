-- Subjects and levels stay inside the vocabulary in src/lib/domain.ts
-- (SUBJECTS + MUSIC_SUBJECTS, LEVELS + MUSIC_LEVELS). Validated against
-- existing rows when the constraint is added. Policies and grants are unchanged.

alter table public.tutors
  add constraint tutors_subjects_check
  check (subjects <@ array[
    'מתמטיקה',
    'אנגלית',
    'לשון',
    'פיזיקה',
    'כימיה',
    'ביולוגיה',
    'היסטוריה',
    'תנ"ך',
    'מדעי המחשב',
    'אזרחות',
    'ספרות',
    'ערבית',
    'פסיכומטרי כמותי',
    'פסיכומטרי מילולי',
    'פסיכומטרי אנגלית',
    'גיטרה',
    'פסנתר',
    'שירה',
    'תופים',
    'כינור',
    'גיטרה בס',
    'יוקולילי',
    'סקסופון',
    'חליל',
    'תאוריה מוזיקלית'
  ]::text[]);

alter table public.tutors
  add constraint tutors_levels_check
  check (levels <@ array[
    'יסודי',
    'חטיבת ביניים',
    'בגרויות',
    'פסיכומטרי',
    'מתחילים',
    'ממשיכים',
    'מתקדמים'
  ]::text[]);
