import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { ErrorState, LoadingState } from '@/components/States';
import { TutorCard } from '@/components/TutorCard';
import { colors, type, ui } from '@/components/theme';
import { availableOn, listApprovedTutors } from '@/lib/api';
import {
  addDays,
  DOMAINS,
  LEVELS,
  levelsOf,
  MUSIC_LEVELS,
  MUSIC_SUBJECTS,
  parseMaxPrice,
  REGIONS,
  SUBJECTS,
  subjectsOf,
  type Domain,
  type Tutor,
  type TutorFilters,
} from '@/lib/domain';
import { formatDayLabel, formatShortDay } from '@/lib/format';
import { useToday } from '@/lib/useToday';

function ChipRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | undefined;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <View style={styles.filter}>
      <Text style={styles.filterLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {options.map((o) => (
          <Chip
            key={o.value}
            label={o.label}
            selected={value === o.value}
            onPress={() => onChange(value === o.value ? undefined : o.value)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const asOptions = (list: readonly string[]) => list.map((v) => ({ value: v, label: v }));
const DOMAIN_OPTIONS = [
  { value: 'all', label: 'הכל' },
  { value: 'academic', label: DOMAINS.academic },
  { value: 'music', label: DOMAINS.music },
] as const;
const MODES = [
  { value: 'online', label: 'אונליין' },
  { value: 'in_person', label: 'פרונטלי' },
] as const;

const DATE_CHIPS = 7;

type Query = TutorFilters & { day?: string };

// "היום", "מחר", then "יום שלישי 14/1"-style labels.
function dayOptions(today: string) {
  return Array.from({ length: DATE_CHIPS }, (_, i) => {
    const day = addDays(today, i);
    const label = i === 0 ? `היום ${formatShortDay(day)}` : i === 1 ? `מחר ${formatShortDay(day)}` : formatDayLabel(day);
    return { value: day, label };
  });
}

export default function Browse() {
  const [filters, setFilters] = useState<TutorFilters>({});
  const [day, setDay] = useState<string | undefined>(undefined);
  // Dates depend on the current day, so they appear only after hydration.
  const today = useToday();
  const [maxPrice, setMaxPrice] = useState('');
  const price = parseMaxPrice(maxPrice);
  const query = useMemo<Query>(() => ({ ...filters, maxPrice: price, day }), [filters, price, day]);
  // Results are tagged with the query they answer; anything else counts as loading.
  const [result, setResult] = useState<{ query: Query; tutors?: Tutor[] } | null>(null);

  const current = result?.query === query ? result : null;
  const tutors = current?.tutors ?? null;
  const error = current && !tutors ? 'לא הצלחנו לטעון את רשימת המורים' : null;

  // Refetches when the filters change (price after a short pause in typing);
  // a superseded request's result is discarded.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      (query.day
        ? availableOn(query.day, signal).then((ids) => listApprovedTutors(query, signal, ids))
        : listApprovedTutors(query, signal)
      ).then(
        (list) => !signal.aborted && setResult({ query, tutors: list }),
        () => !signal.aborted && setResult({ query }),
      );
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  const set = <K extends keyof TutorFilters>(key: K) => (v: TutorFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: v }));

  // "הכל" is no domain. A subject or level outside the new domain is cleared.
  const setDomain = (next: Domain | undefined) =>
    setFilters((f) => ({
      ...f,
      domain: next,
      subject: !next || (f.subject !== undefined && subjectsOf(next).some((s) => s === f.subject)) ? f.subject : undefined,
      level: !next || (f.level !== undefined && levelsOf(next).some((l) => l === f.level)) ? f.level : undefined,
    }));

  const subjectList = filters.domain ? subjectsOf(filters.domain) : [...SUBJECTS, ...MUSIC_SUBJECTS];
  const levelList = filters.domain ? levelsOf(filters.domain) : [...LEVELS, ...MUSIC_LEVELS];

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>מוצאים מורה פרטי</Text>
        <ChipRow
          label="תחום"
          options={DOMAIN_OPTIONS}
          value={filters.domain ?? 'all'}
          onChange={(v) => setDomain(v === 'academic' || v === 'music' ? v : undefined)}
        />
        <ChipRow label="אזור" options={asOptions(REGIONS)} value={filters.region} onChange={set('region')} />
        <ChipRow label="שלב" options={asOptions(levelList)} value={filters.level} onChange={set('level')} />
        <ChipRow label="מקצוע" options={asOptions(subjectList)} value={filters.subject} onChange={set('subject')} />
        <ChipRow label="אופן הלימוד" options={MODES} value={filters.mode} onChange={set('mode')} />
        {today ? <ChipRow label="פנוי בתאריך" options={dayOptions(today)} value={day} onChange={setDay} /> : null}
        <Field
          label="מחיר מקסימלי לשיעור (₪)"
          value={maxPrice}
          onChangeText={setMaxPrice}
          inputMode="numeric"
          placeholder="ללא הגבלה"
        />
        {error ? <ErrorState message={error} /> : null}
        {!tutors && !error ? <LoadingState /> : null}
        {tutors ? <Text style={ui.muted}>נמצאו {tutors.length} מורים</Text> : null}
        {tutors?.map((t) => (
          <TutorCard key={t.id} tutor={t} />
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  filter: { gap: 6 },
  filterLabel: { ...type.label, color: colors.text },
  chips: { gap: 8 },
});
