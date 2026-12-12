import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Booking } from '@/lib/api';
import { ACTIVE_STATUSES, addDays, gridHours, jerusalemParts } from '@/lib/domain';
import { formatShortDay, formatTime } from '@/lib/format';

import { STATUS_COLOR } from './BookingCard';
import { colors, fonts, radius, type } from './theme';

const SHORT_WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const HOUR_HEIGHT = 30;
const AXIS_WIDTH = 34;

type Props = {
  weekStart: string; // a Sunday, "YYYY-MM-DD"
  today: string;
  bookings: Booking[];
  onSelectDay: (day: string) => void;
};

// Sunday-to-Saturday grid, 06:00-24:00 Israel time (wider if a lesson falls
// outside), with the active bookings as blocks. Tapping a day header or a
// booking opens that day.
export function WeekCalendar({ weekStart, today, bookings, onSelectDay }: Props) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const lessons = bookings
    .filter((b) => ACTIVE_STATUSES.includes(b.status))
    .map((b) => {
      const p = jerusalemParts(new Date(b.starts_at));
      const minutes = (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000;
      return { booking: b, day: p.day, startMin: p.hour * 60 + p.minute, minutes };
    })
    .filter((l) => days.includes(l.day));
  const { first, last } = gridHours(lessons);
  const hours = Array.from({ length: last - first }, (_, i) => first + i);

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={{ width: AXIS_WIDTH }} />
        {days.map((day, i) => (
          <Pressable
            key={day}
            accessibilityRole="button"
            onPress={() => onSelectDay(day)}
            style={[styles.header, day === today && styles.today]}>
            <Text style={styles.headerName}>{SHORT_WEEKDAYS[i]}</Text>
            <Text style={styles.headerDate}>{formatShortDay(day)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <View style={{ width: AXIS_WIDTH }}>
          {hours.map((h) => (
            <Text key={h} style={styles.hour}>
              {String(h % 24).padStart(2, '0')}
            </Text>
          ))}
        </View>
        {days.map((day) => (
          <View key={day} style={styles.column}>
            {hours.map((h) => (
              <View key={h} style={styles.cell} />
            ))}
            {lessons
              .filter((l) => l.day === day)
              .map(({ booking: b, startMin, minutes }) => {
                return (
                  <Pressable
                    key={b.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatTime(b.starts_at)} ${b.lesson_types?.name ?? ''}`}
                    onPress={() => onSelectDay(day)}
                    style={[
                      styles.block,
                      {
                        top: ((startMin - first * 60) / 60) * HOUR_HEIGHT,
                        height: Math.max((minutes / 60) * HOUR_HEIGHT - 2, 14),
                        backgroundColor: STATUS_COLOR[b.status],
                      },
                    ]}>
                    <Text style={styles.blockText} numberOfLines={2}>
                      {formatTime(b.starts_at)}
                    </Text>
                  </Pressable>
                );
              })}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  header: { flex: 1, alignItems: 'center', paddingVertical: 6, backgroundColor: colors.surface },
  today: { backgroundColor: colors.primaryTint },
  headerName: { ...type.caption, color: colors.muted },
  headerDate: { ...type.caption, fontSize: 13, fontWeight: fonts.bold, color: colors.text },
  hour: { ...type.caption, height: HOUR_HEIGHT, fontSize: 11, color: colors.muted, textAlign: 'center' },
  column: { flex: 1, borderStartWidth: 1, borderColor: colors.border },
  cell: { height: HOUR_HEIGHT, borderTopWidth: 1, borderColor: colors.surface },
  block: { position: 'absolute', left: 1, right: 1, borderRadius: 4, padding: 2 },
  blockText: { ...type.caption, fontSize: 10, lineHeight: 12, color: colors.onPrimary, fontWeight: fonts.bold },
});
