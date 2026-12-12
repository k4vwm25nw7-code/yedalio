import { Ionicons } from '@expo/vector-icons';
import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import {
  addDays,
  DOMAINS,
  LEVELS,
  levelsOf,
  MUSIC_LEVELS,
  MUSIC_SUBJECTS,
  POPULAR_SUBJECTS,
  REGIONS,
  SUBJECTS,
  subjectsOf,
  weekdayOf,
  WEEKDAYS,
  type Domain,
  type TutorFilters,
} from '@/lib/domain';
import { formatDayLabel, formatShortDay } from '@/lib/format';

import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { Chip } from './Chip';
import { haptic, PressableScale } from './PressableScale';
import { Segmented } from './Segmented';
import { colors, fonts, radius, space, type } from './theme';
import { useEnter } from './useEnter';

export type BrowseQuery = TutorFilters & { day?: string };

export const DAYS_AHEAD = 7;
export const PRICE_CAPS = [100, 150, 200] as const;

const DOMAIN_TILES = [
  { value: 'academic', icon: 'school-outline' as const, hint: 'מקצועות, בגרויות ופסיכומטרי' },
  { value: 'music', icon: 'musical-notes-outline' as const, hint: 'כלי נגינה, שירה ותאוריה' },
] as const;

const DOMAIN_ICON_SIZE = 22;
const MODE_OPTIONS = [
  { value: 'all', label: 'הכל' },
  { value: 'online', label: 'אונליין' },
  { value: 'in_person', label: 'פרונטלי' },
] as const;
const PRICE_OPTIONS = [
  { value: 'all', label: 'ללא הגבלה' },
  ...PRICE_CAPS.map((p) => ({ value: String(p), label: `עד ₪${p}` })),
];

export const ALL_REGIONS = 'כל הארץ';
export const ANY_TIME = 'מתי שנוח';

// "היום", "מחר", then "יום שלישי 14/1".
export function dayLabel(day: string, today: string | null): string {
  if (day === today) return 'היום';
  if (today && day === addDays(today, 1)) return 'מחר';
  return formatDayLabel(day);
}

export const modeFilterLabel = (mode: BrowseQuery['mode']) => MODE_OPTIONS.find((o) => o.value === (mode ?? 'all'))!.label;

export const priceLabel = (maxPrice: number | undefined) =>
  maxPrice === undefined ? 'ללא הגבלה' : `עד ₪${maxPrice}`;

// A subject or level outside the new domain is cleared ("הכל" is no domain).
export function withDomain(q: BrowseQuery, domain: Domain | undefined): BrowseQuery {
  const inDomain = (list: readonly string[], v: string | undefined) => v !== undefined && list.some((x) => x === v);
  return {
    ...q,
    domain,
    subject: !domain || inDomain(subjectsOf(domain), q.subject) ? q.subject : undefined,
    level: !domain || inDomain(levelsOf(domain), q.level) ? q.level : undefined,
  };
}

export function activeFilterCount(q: BrowseQuery): number {
  return [q.domain, q.subject, q.level, q.region, q.mode, q.day, q.maxPrice].filter((v) => v !== undefined).length;
}

type SectionId = 'domain' | 'subject' | 'level' | 'region' | 'mode' | 'day' | 'price';

function Chevron({ open }: { open: boolean }) {
  return <View style={[styles.chevron, { transform: [{ rotate: open ? '-135deg' : '45deg' }] }]} />;
}

// Expanded body of the open section; fades and rises in.
function SectionBody({ children }: { children: ReactNode }) {
  const entering = useEnter();
  return <Animated.View style={[styles.sectionBody, entering]}>{children}</Animated.View>;
}

function Section({
  title,
  value,
  active,
  open,
  onToggle,
  children,
}: {
  title: string;
  value: string;
  active: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <View style={[styles.section, open && styles.sectionOpen]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}: ${value}`}
        onPress={onToggle}
        style={({ pressed }) => [styles.sectionHeader, pressed && styles.sectionHeaderPressed]}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <View style={styles.sectionValueWrap}>
          {open ? null : (
            <Text style={[styles.sectionValue, active && styles.sectionValueActive]} numberOfLines={1}>
              {value}
            </Text>
          )}
          <Chevron open={open} />
        </View>
      </Pressable>
      {open ? <SectionBody>{children}</SectionBody> : null}
    </View>
  );
}

function ChipWrap({
  options,
  value,
  onChange,
}: {
  options: readonly string[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  return (
    <View style={styles.wrap}>
      {options.map((o) => (
        <Chip key={o} label={o} selected={value === o} onPress={() => onChange(value === o ? undefined : o)} />
      ))}
    </View>
  );
}

// Two big tiles for the domains, then a quieter "הכל" row.
function DomainChoice({ value, onChange }: { value: Domain | undefined; onChange: (v: Domain | undefined) => void }) {
  const allSelected = value === undefined;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="תחום" style={styles.groups}>
      <View style={styles.domainRow}>
        {DOMAIN_TILES.map((t) => {
          const selected = value === t.value;
          return (
            <PressableScale
              key={t.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={DOMAINS[t.value]}
              onPress={() => {
                if (selected) return;
                onChange(t.value);
              }}
              style={[styles.domainTile, selected && styles.domainTileSelected]}>
              <View style={[styles.domainIconCircle, selected && styles.domainIconCircleSelected]}>
                <Ionicons
                  name={t.icon}
                  size={DOMAIN_ICON_SIZE}
                  color={selected ? colors.primary : colors.muted}
                />
              </View>
              <Text style={[styles.domainLabel, selected && styles.domainLabelSelected]}>{DOMAINS[t.value]}</Text>
              <Text style={styles.domainHint}>{t.hint}</Text>
            </PressableScale>
          );
        })}
      </View>
      <PressableScale
        accessibilityRole="radio"
        accessibilityState={{ checked: allSelected }}
        onPress={() => {
          if (allSelected) return;
          onChange(undefined);
        }}
        style={[styles.domainAll, allSelected && styles.domainTileSelected]}>
        <Text style={[styles.domainAllLabel, allSelected && styles.domainLabelSelected]}>הכל</Text>
      </PressableScale>
    </View>
  );
}

// With a domain, its own subjects. Without one, a few popular ones and a link
// that reveals both full vocabularies.
function SubjectPicker({
  domain,
  value,
  onChange,
}: {
  domain: Domain | undefined;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  if (domain) return <ChipWrap options={subjectsOf(domain)} value={value} onChange={onChange} />;
  if (showAll) {
    return <DomainGrouped domain={undefined} academic={SUBJECTS} music={MUSIC_SUBJECTS} value={value} onChange={onChange} />;
  }
  const popular: readonly string[] = POPULAR_SUBJECTS;
  // A chosen subject outside the popular few stays visible.
  const options = value && !popular.includes(value) ? [value, ...popular.slice(0, -1)] : popular;
  return (
    <View style={styles.groups}>
      <ChipWrap options={options} value={value} onChange={onChange} />
      <Pressable
        accessibilityRole="button"
        onPress={() => setShowAll(true)}
        style={({ pressed }) => [styles.more, pressed && styles.sectionHeaderPressed]}>
        <Text style={styles.moreLabel}>הצגת הכל ({SUBJECTS.length + MUSIC_SUBJECTS.length})</Text>
      </Pressable>
    </View>
  );
}

// With no domain chosen, both vocabularies show under their domain names.
function DomainGrouped({
  domain,
  academic,
  music,
  value,
  onChange,
}: {
  domain: Domain | undefined;
  academic: readonly string[];
  music: readonly string[];
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  if (domain) return <ChipWrap options={domain === 'academic' ? academic : music} value={value} onChange={onChange} />;
  return (
    <View style={styles.groups}>
      <Text style={styles.groupLabel}>{DOMAINS.academic}</Text>
      <ChipWrap options={academic} value={value} onChange={onChange} />
      <Text style={styles.groupLabel}>{DOMAINS.music}</Text>
      <ChipWrap options={music} value={value} onChange={onChange} />
    </View>
  );
}

function RegionList({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const options = [undefined, ...REGIONS];
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="אזור" style={styles.regionGrid}>
      {options.map((r) => {
        const selected = value === r;
        return (
          <Pressable
            key={r ?? ALL_REGIONS}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (selected) return;
              haptic();
              onChange(r);
            }}
            style={({ pressed }) => [styles.region, selected && styles.regionSelected, pressed && styles.regionPressed]}>
            <View style={[styles.radio, selected && styles.radioSelected]}>
              {selected ? <View style={styles.radioDot} /> : null}
            </View>
            <Text style={[styles.regionLabel, selected && styles.regionLabelSelected]} numberOfLines={1}>
              {r ?? ALL_REGIONS}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function DayStrip({
  today,
  value,
  onChange,
}: {
  today: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
}) {
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i));
  const tile = (key: string, top: string, bottom: string, selected: boolean, onPress: () => void, label: string) => (
    <PressableScale
      key={key}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.day, selected && styles.daySelected]}>
      <Text style={[styles.dayTop, selected && styles.daySelectedText]}>{top}</Text>
      <Text style={[styles.dayBottom, selected && styles.daySelectedText]}>{bottom}</Text>
    </PressableScale>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {tile('any', 'כל', 'יום', value === undefined, () => onChange(undefined), ANY_TIME)}
      {days.map((d, i) =>
        tile(
          d,
          i === 0 ? 'היום' : i === 1 ? 'מחר' : WEEKDAYS[weekdayOf(d)],
          formatShortDay(d),
          value === d,
          () => onChange(value === d ? undefined : d),
          formatDayLabel(d),
        ),
      )}
    </ScrollView>
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  query: BrowseQuery;
  onChange: Dispatch<SetStateAction<BrowseQuery>>;
  today: string | null;
  // Live result count for the current query; null while it is being counted.
  count: number | null;
  failed: boolean;
};

function resultsLabel(count: number | null, failed: boolean): string {
  if (failed || count === null) return 'הצגת תוצאות';
  if (count === 0) return 'אין מורים מתאימים';
  return count === 1 ? 'הצגת מורה אחד' : `הצגת ${count} מורים`;
}

// Stepped filters: one section open at a time, the others show their value.
export function FilterSheet({ open, onClose, query, onChange, today, count, failed }: Props) {
  // Each opening starts at the first useful step: the domain until one is chosen.
  const firstSection = (): SectionId => (query.domain ? 'subject' : 'domain');
  const [section, setSection] = useState<SectionId | null>(firstSection);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSection(firstSection());
  }
  const toggle = (id: SectionId) => () => setSection((s) => (s === id ? null : id));
  const set =
    <K extends keyof BrowseQuery>(key: K) =>
    (v: BrowseQuery[K]) =>
      onChange((prev) => (Object.is(prev[key], v) ? prev : { ...prev, [key]: v }));
  const { domain } = query;
  const counting = count === null && !failed;
  const applied = activeFilterCount(query);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="סינון"
      footer={
        <View style={styles.footer}>
          <Button title="ניקוי" variant="ghost" onPress={() => onChange({})} disabled={applied === 0} />
          <PressableScale accessibilityRole="button" onPress={onClose} style={styles.show}>
            {counting ? <ActivityIndicator size="small" color={colors.onPrimary} /> : null}
            <Text style={styles.showLabel}>{resultsLabel(count, failed)}</Text>
          </PressableScale>
        </View>
      }>
      <View style={styles.sections}>
        <Section
          title="תחום"
          value={domain ? DOMAINS[domain] : 'הכל'}
          active={!!domain}
          open={section === 'domain'}
          onToggle={toggle('domain')}>
          <DomainChoice
            value={domain}
            onChange={(v) => {
              onChange((prev) => {
                if (prev.domain === v) return prev;
                return withDomain(prev, v);
              });
              if (domain !== v) setSection('subject');
            }}
          />
        </Section>
        <Section
          title={domain === 'music' ? 'כלי נגינה' : domain === 'academic' ? 'מקצוע' : 'מקצוע או כלי'}
          value={query.subject ?? 'הכל'}
          active={!!query.subject}
          open={section === 'subject'}
          onToggle={toggle('subject')}>
          <SubjectPicker domain={domain} value={query.subject} onChange={set('subject')} />
        </Section>
        <Section
          title={domain === 'music' ? 'רמה' : domain === 'academic' ? 'שלב' : 'שלב או רמה'}
          value={query.level ?? 'הכל'}
          active={!!query.level}
          open={section === 'level'}
          onToggle={toggle('level')}>
          <DomainGrouped domain={domain} academic={LEVELS} music={MUSIC_LEVELS} value={query.level} onChange={set('level')} />
        </Section>
        <Section
          title="אזור"
          value={query.region ?? ALL_REGIONS}
          active={!!query.region}
          open={section === 'region'}
          onToggle={toggle('region')}>
          <RegionList value={query.region} onChange={set('region')} />
        </Section>
        <Section
          title="אופן הלימוד"
          value={modeFilterLabel(query.mode)}
          active={!!query.mode}
          open={section === 'mode'}
          onToggle={toggle('mode')}>
          <Segmented
            label="אופן הלימוד"
            options={MODE_OPTIONS}
            value={query.mode ?? 'all'}
            onChange={(v) => set('mode')(v === 'all' ? undefined : v)}
          />
        </Section>
        {today ? (
          <Section
            title="מתי"
            value={query.day ? dayLabel(query.day, today) : ANY_TIME}
            active={!!query.day}
            open={section === 'day'}
            onToggle={toggle('day')}>
            <DayStrip today={today} value={query.day} onChange={set('day')} />
          </Section>
        ) : null}
        <Section
          title="מחיר לשיעור"
          value={priceLabel(query.maxPrice)}
          active={query.maxPrice !== undefined}
          open={section === 'price'}
          onToggle={toggle('price')}>
          <Segmented
            label="מחיר לשיעור"
            options={PRICE_OPTIONS}
            value={query.maxPrice === undefined ? 'all' : String(query.maxPrice)}
            onChange={(v) => set('maxPrice')(v === 'all' ? undefined : Number(v))}
          />
        </Section>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sections: { gap: 0 },
  section: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  sectionOpen: { paddingBottom: space.lg },
  sectionHeader: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderRadius: radius.sm,
  },
  sectionHeaderPressed: { opacity: 0.6 },
  sectionTitle: { ...type.body, fontWeight: fonts.medium, color: colors.text },
  sectionValueWrap: { flexDirection: 'row', alignItems: 'center', gap: space.md, flexShrink: 1 },
  sectionValue: { ...type.small, color: colors.muted, flexShrink: 1 },
  sectionValueActive: { color: colors.primary, fontWeight: fonts.medium },
  chevron: {
    width: 8,
    height: 8,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.muted,
    marginTop: -3,
  },
  sectionBody: { gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  groups: { gap: space.sm },
  more: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', borderRadius: radius.sm },
  moreLabel: { ...type.small, fontWeight: fonts.medium, color: colors.primary, textDecorationLine: 'underline' },
  domainRow: { flexDirection: 'row', gap: space.sm },
  domainTile: {
    flex: 1,
    minHeight: 112,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
    gap: 2,
  },
  domainTileSelected: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  domainIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.xs,
  },
  domainIconCircleSelected: { backgroundColor: colors.primaryTint },
  domainLabel: { ...type.body, fontWeight: fonts.bold, color: colors.text },
  domainLabelSelected: { color: colors.primary },
  domainHint: { ...type.caption, color: colors.muted, alignSelf: 'stretch' },
  domainAll: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  domainAllLabel: { ...type.small, fontWeight: fonts.medium, color: colors.text },
  groupLabel: { ...type.caption, fontWeight: fonts.medium, color: colors.muted },
  regionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  region: {
    width: '48%',
    flexGrow: 1,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  regionSelected: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  regionPressed: { opacity: 0.7 },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  regionLabel: { ...type.small, color: colors.text, flexShrink: 1 },
  regionLabelSelected: { fontWeight: fonts.medium, color: colors.primary },
  strip: { gap: space.sm },
  day: {
    width: 56,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  daySelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayTop: { ...type.caption, fontSize: 13, color: colors.muted },
  dayBottom: { ...type.body, fontWeight: fonts.bold, color: colors.text },
  daySelectedText: { color: colors.onPrimary },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  show: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  showLabel: { ...type.body, fontWeight: fonts.bold, color: colors.onPrimary },
});
