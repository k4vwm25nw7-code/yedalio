import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import type { Booking } from '@/lib/api';
import { jerusalemDay, weekdayOf, WEEKDAYS, type BookingStatus } from '@/lib/domain';
import { formatMonthShort, formatTimeRange } from '@/lib/format';

import { Avatar } from './Avatar';
import { Skeleton, useShimmer } from './Skeleton';
import { colors, fonts, radius, shadow, space, type } from './theme';
import { useEnter } from './useEnter';

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending: 'ממתין לאישור',
  confirmed: 'מאושר',
  declined: 'נדחה',
  cancelled: 'בוטל',
};

export const STATUS_COLOR: Record<BookingStatus, string> = {
  pending: colors.warning,
  confirmed: colors.success,
  declined: colors.danger,
  cancelled: colors.muted,
};

const STATUS_TINT: Record<BookingStatus, string> = {
  pending: colors.warningTint,
  confirmed: colors.successTint,
  declined: colors.dangerTint,
  cancelled: colors.surface,
};

const DATE_BLOCK = 64;

// Weekday, day of month and month, all in Israel time.
function DateBlock({ startsAt, dim }: { startsAt: string; dim: boolean }) {
  const day = jerusalemDay(new Date(startsAt));
  return (
    <View style={[styles.date, dim && styles.dateDim]}>
      <Text style={[styles.dateWeekday, dim && styles.dimText]}>{WEEKDAYS[weekdayOf(day)]}</Text>
      <Text style={[styles.dateDay, dim && styles.dimText]}>{Number(day.slice(8))}</Text>
      <Text style={[styles.dateMonth, dim && styles.dimText]}>{formatMonthShort(startsAt)}</Text>
    </View>
  );
}

function StatusChip({ status }: { status: BookingStatus }) {
  return (
    <View style={[styles.status, { backgroundColor: STATUS_TINT[status] }]}>
      <View style={[styles.statusDot, { backgroundColor: STATUS_COLOR[status] }]} />
      <Text style={[styles.statusLabel, { color: STATUS_COLOR[status] }]}>{STATUS_LABEL[status]}</Text>
    </View>
  );
}

function Chevron({ open }: { open: boolean }) {
  return <View style={[styles.chevron, { transform: [{ rotate: open ? '-135deg' : '45deg' }] }]} />;
}

// The expanded actions fade and rise in.
function Details({ children }: { children: ReactNode }) {
  const entering = useEnter();
  return <Animated.View style={[styles.details, entering]}>{children}</Animated.View>;
}

type Props = {
  booking: Booking;
  showTutor?: boolean;
  // A short call to action on the collapsed card, e.g. "אפשר לדרג".
  hint?: string;
  // With onToggle the card collapses: children show only while expanded.
  expanded?: boolean;
  onToggle?: () => void;
  children?: ReactNode;
};

// One lesson: a big date, the time, lesson type, status and (for students)
// the tutor. Actions go in children.
export function BookingCard({ booking, showTutor = true, hint, expanded = false, onToggle, children }: Props) {
  const inactive = booking.status === 'cancelled' || booking.status === 'declined';
  const tutor = showTutor ? booking.tutors : null;
  const summary = (
    <>
      <View style={styles.top}>
        <DateBlock startsAt={booking.starts_at} dim={inactive} />
        <View style={styles.main}>
          <Text style={[styles.time, inactive && styles.timeInactive]}>
            {formatTimeRange(booking.starts_at, booking.ends_at)}
          </Text>
          {booking.lesson_types ? (
            <Text style={styles.lessonType} numberOfLines={1}>
              {booking.lesson_types.name}
            </Text>
          ) : null}
          <StatusChip status={booking.status} />
        </View>
        {onToggle ? <Chevron open={expanded} /> : null}
      </View>
      {booking.note ? (
        <Text style={styles.note} numberOfLines={onToggle && !expanded ? 1 : undefined}>
          {booking.note}
        </Text>
      ) : null}
      {tutor || hint ? (
        <View style={styles.footer}>
          {tutor ? (
            <View style={styles.tutor}>
              <Avatar name={tutor.display_name} uri={tutor.photo_url} seed={booking.tutor_id} size={28} />
              <Text style={styles.tutorName} numberOfLines={1}>
                {tutor.display_name}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {hint && !expanded ? <Text style={styles.hint}>{hint}</Text> : null}
        </View>
      ) : null}
    </>
  );
  return (
    <View style={styles.card}>
      {onToggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityHint={expanded ? 'סגירת הפרטים' : 'פתיחת הפרטים והפעולות'}
          onPress={onToggle}
          style={({ pressed }) => [styles.summary, pressed && styles.summaryPressed]}>
          {summary}
        </Pressable>
      ) : (
        <View style={styles.summary}>{summary}</View>
      )}
      {children && (expanded || !onToggle) ? <Details>{children}</Details> : null}
    </View>
  );
}

// Same footprint as a collapsed BookingCard.
export function BookingCardSkeleton() {
  const shimmer = useShimmer();
  return (
    <View style={[styles.card, styles.skeletonCard]}>
      <View style={[styles.summary, styles.top]}>
        <Skeleton shimmer={shimmer} style={styles.skeletonDate} />
        <View style={styles.main}>
          <Skeleton shimmer={shimmer} style={styles.skeletonTime} />
          <Skeleton shimmer={shimmer} style={styles.skeletonLine} />
          <Skeleton shimmer={shimmer} style={styles.skeletonChip} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    boxShadow: shadow.lifted,
    overflow: 'hidden',
  },
  summary: { padding: space.lg, gap: space.md },
  summaryPressed: { backgroundColor: colors.surface },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  date: {
    width: DATE_BLOCK,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.primaryTint,
    alignItems: 'center',
  },
  dateDim: { backgroundColor: colors.surface },
  dateWeekday: { ...type.caption, fontWeight: fonts.medium, color: colors.primary },
  dateDay: { ...type.title, lineHeight: 30, color: colors.primary, fontVariant: ['tabular-nums'] },
  dateMonth: { ...type.caption, color: colors.primary },
  dimText: { color: colors.muted },
  main: { flex: 1, gap: space.xs, alignItems: 'flex-start' },
  time: { ...type.heading, fontSize: 20, lineHeight: 26, color: colors.text, fontVariant: ['tabular-nums'] },
  timeInactive: { color: colors.muted, textDecorationLine: 'line-through' },
  lessonType: { ...type.small, color: colors.muted, alignSelf: 'stretch' },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 24,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    marginTop: 2,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusLabel: { ...type.caption, fontSize: 13, lineHeight: 18, fontWeight: fonts.medium },
  chevron: {
    width: 9,
    height: 9,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.muted,
    marginHorizontal: space.xs,
  },
  note: { ...type.small, color: colors.muted },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tutor: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  tutorName: { ...type.label, color: colors.text, flexShrink: 1 },
  hint: { ...type.caption, fontSize: 13, fontWeight: fonts.medium, color: colors.primary },
  details: {
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    paddingTop: space.md,
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  skeletonCard: { boxShadow: 'none' },
  skeletonDate: { width: DATE_BLOCK, height: 76, borderRadius: radius.lg },
  skeletonTime: { width: 120, height: 20 },
  skeletonLine: { width: '60%', height: 12 },
  skeletonChip: { width: 72, height: 22, borderRadius: radius.pill },
});
