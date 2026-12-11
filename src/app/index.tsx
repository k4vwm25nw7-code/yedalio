import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { TutorCard } from '@/components/TutorCard';
import { ui } from '@/components/theme';
import { listApprovedTutors } from '@/lib/api';
import { filterTutors, LEVELS, REGIONS, SUBJECTS, type Tutor, type TutorFilters } from '@/lib/domain';

function ChipRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: string; label: string }[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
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
  const [tutors, setTutors] = useState<Tutor[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<TutorFilters>({});
  const [maxPrice, setMaxPrice] = useState('');

  useEffect(() => {
    listApprovedTutors()
      .then(setTutors)
      .catch(() => setError('לא הצלחנו לטעון את רשימת המורים'));
  }, []);

  const price = Number(maxPrice);
  const visible = useMemo(
    () =>
      filterTutors(tutors ?? [], {
        ...filters,
        maxPrice: maxPrice.trim() && price > 0 ? price : undefined,
      }),
    [tutors, filters, maxPrice, price],
  );

  const set = (key: keyof TutorFilters) => (v: string | undefined) =>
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
        {tutors ? <Text style={ui.muted}>נמצאו {visible.length} מורים</Text> : null}
        {visible.map((t) => (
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
