import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { getBusy } from '@/lib/api';
import {
  addDays,
  busyWindow,
  computeSlots,
  jerusalemDay,
  slotCovered,
  weekdayOf,
  WEEKDAYS,
  type AvailabilityRule,
  type BusyRange,
  type LessonType,
  type TimeOff,
  type TimeWindow,
  type TutorSettings,
} from '@/lib/domain';
import { formatDayLabel, formatShortDay, formatTime } from '@/lib/format';
import { useNow } from '@/lib/useNow';

import { PressableScale } from './PressableScale';
import { Skeleton, useShimmer } from './Skeleton';
import { EmptyState, ErrorState, LoadingState } from './States';
import { colors, fonts, radius, shadow, space, type, ui } from './theme';

type Props = {
  tutorId: string;
  settings: TutorSettings;
  lessonType: LessonType;
  rules: AvailabilityRule[];
  timeOff: TimeOff[];
  // When rescheduling: the booking being moved does not block its own slots,
  // and its current start is not offered (moving there would change nothing).
  excludeStart?: string;
  onSelect: (startsAt: string) => void;
};

type Loaded = { busy: BusyRange[]; range: TimeWindow };

// Same footprint as the day strip and a row of slots.
function SlotsSkeleton() {
  const shimmer = useShimmer();
  return (
    <LoadingState label="טוענים מועדים פנויים">
      <View style={styles.wrap}>
        <View style={styles.strip}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} shimmer={shimmer} style={styles.skeletonDay} />
          ))}
        </View>
        <Skeleton shimmer={shimmer} style={styles.skeletonCaption} />
        <View style={styles.grid}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} shimmer={shimmer} style={styles.skeletonSlot} />
          ))}
        </View>
      </View>
    </LoadingState>
  );
}

// Date strip for the booking horizon plus the free slots of the chosen day.
// Busy ranges are refetched whenever the screen gains focus and whenever the
// Israel day changes (the strip then moves on by a day); slots for every day
// are computed locally with the same rules as the server (free_slots_at),
// against a clock that keeps ticking while the screen is open. Only slots
// inside the loaded window are shown.
export function SlotPicker({ tutorId, settings, lessonType, rules, timeOff, excludeStart, onSelect }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosenDay, setChosenDay] = useState<string | null>(null);
  const now = useNow();
  const today = now ? jerusalemDay(now) : null;
  const { horizon_days: horizonDays, buffer_min: bufferMin } = settings;

  // "now" is only known on the client, so it is read in the effect, never during render.
  useFocusEffect(
    useCallback(() => {
      if (!today) return;
      let active = true;
      const range = busyWindow(new Date(), { horizon_days: horizonDays, buffer_min: bufferMin });
      getBusy(tutorId, new Date(range.from), new Date(range.to)).then(
        (busy) => {
          if (!active) return;
          setLoaded({ busy, range });
          setFailed(false);
        },
        () => active && setFailed(true),
      );
      return () => {
        active = false;
      };
    }, [tutorId, horizonDays, bufferMin, today]),
  );

  const days = useMemo(() => {
    if (!loaded || !now) return [];
    const busy = loaded.busy.filter((b) => excludeStart === undefined || Date.parse(b.start) !== Date.parse(excludeStart));
    const today = jerusalemDay(now);
    return Array.from({ length: settings.horizon_days }, (_, i) => {
      const day = addDays(today, i);
      const slots = computeSlots({
        day,
        now,
        lessonMinutes: lessonType.minutes,
        rules,
        timeOff,
        busy,
        settings,
      }).filter(
        (slot) =>
          slotCovered(slot, lessonType.minutes, settings.buffer_min, loaded.range) &&
          (excludeStart === undefined || slot.getTime() !== Date.parse(excludeStart)),
      );
      return { day, slots };
    });
  }, [loaded, now, excludeStart, lessonType.minutes, rules, timeOff, settings]);

  if (failed) return <ErrorState message="לא הצלחנו לטעון את המועדים הפנויים" />;
  if (!loaded || !now) return <SlotsSkeleton />;

  const firstOpen = days.find((d) => d.slots.length > 0)?.day ?? null;
  if (!firstOpen) return <EmptyState title="אין כרגע מועדים פנויים." />;
  const day = days.find((d) => d.day === chosenDay && d.slots.length > 0) ?? days.find((d) => d.day === firstOpen)!;

  return (
    <View style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {days.map((d) => {
          const open = d.slots.length > 0;
          const selected = d.day === day.day;
          return (
            <PressableScale
              key={d.day}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: !open }}
              accessibilityLabel={formatDayLabel(d.day)}
              disabled={!open}
              onPress={() => setChosenDay(d.day)}
              style={[styles.day, selected && styles.daySelected, !open && styles.dayClosed]}>
              <Text style={[styles.dayName, selected && styles.selectedText]}>{WEEKDAYS[weekdayOf(d.day)]}</Text>
              <Text style={[styles.dayDate, selected && styles.selectedText]}>{formatShortDay(d.day)}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>
      <Text style={ui.muted}>{formatDayLabel(day.day)} · שעון ישראל</Text>
      <View style={styles.grid}>
        {day.slots.map((slot) => (
          <PressableScale
            key={slot.toISOString()}
            accessibilityRole="button"
            onPress={() => onSelect(slot.toISOString())}
            style={styles.slot}>
            <Text style={styles.slotText}>{formatTime(slot)}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  strip: { flexDirection: 'row', gap: space.sm },
  day: {
    width: 58,
    paddingVertical: space.sm + 2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  daySelected: { backgroundColor: colors.primary, borderColor: colors.primary, boxShadow: shadow.raised },
  dayClosed: { opacity: 0.35 },
  dayName: { ...type.caption, fontSize: 13, color: colors.muted },
  dayDate: { ...type.body, fontWeight: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] },
  selectedText: { color: colors.onPrimary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  slot: {
    minWidth: 76,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotText: { ...type.body, fontSize: 15, fontWeight: fonts.bold, color: colors.primary, fontVariant: ['tabular-nums'] },
  skeletonDay: { width: 58, height: 60, borderRadius: radius.lg },
  skeletonCaption: { width: 160, height: 12 },
  skeletonSlot: { width: 76, height: 44, borderRadius: radius.pill },
});
