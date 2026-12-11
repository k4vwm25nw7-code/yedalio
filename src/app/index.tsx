import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { TutorCard } from '@/components/TutorCard';
import { ui } from '@/components/theme';
import { listApprovedTutors } from '@/lib/api';
import { LEVELS, parseMaxPrice, REGIONS, SUBJECTS, type Tutor, type TutorFilters } from '@/lib/domain';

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
const MODES = [
  { value: 'online', label: 'אונליין' },
  { value: 'in_person', label: 'פרונטלי' },
] as const;

export default function Browse() {
  const [filters, setFilters] = useState<TutorFilters>({});
  const [maxPrice, setMaxPrice] = useState('');
  const price = parseMaxPrice(maxPrice);
  const query = useMemo(() => ({ ...filters, maxPrice: price }), [filters, price]);
  // Results are tagged with the query they answer; anything else counts as loading.
  const [result, setResult] = useState<{ query: TutorFilters; tutors?: Tutor[] } | null>(null);
  const current = result?.query === query ? result : null;
  const tutors = current?.tutors ?? null;
  const error = current && !tutors ? 'לא הצלחנו לטעון את רשימת המורים' : null;

  // Refetches when the filters change (price after a short pause in typing);
  // a superseded request's result is discarded.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      listApprovedTutors(query, signal).then(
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

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>מוצאים מורה פרטי</Text>
        <ChipRow label="אזור" options={asOptions(REGIONS)} value={filters.region} onChange={set('region')} />
        <ChipRow label="שלב" options={asOptions(LEVELS)} value={filters.level} onChange={set('level')} />
        <ChipRow label="מקצוע" options={asOptions(SUBJECTS)} value={filters.subject} onChange={set('subject')} />
        <ChipRow label="אופן הלימוד" options={MODES} value={filters.mode} onChange={set('mode')} />
        <Field
          label="מחיר מקסימלי לשעה (₪)"
          value={maxPrice}
          onChangeText={setMaxPrice}
          inputMode="numeric"
          placeholder="ללא הגבלה"
        />
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {!tutors && !error ? <ActivityIndicator /> : null}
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
  filterLabel: { fontSize: 14, fontWeight: '600' },
  chips: { gap: 8 },
});
