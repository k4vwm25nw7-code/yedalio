import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Booking } from '@/lib/api';
import { ACTIVE_STATUSES, addDays, DAY_END_MIN, DAY_START_MIN, jerusalemParts } from '@/lib/domain';
import { formatShortDay, formatTime } from '@/lib/format';

import { STATUS_COLOR } from './BookingCard';
import { colors } from './theme';

const SHORT_WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const HOUR_HEIGHT = 30;
const AXIS_WIDTH = 34;
const HOURS = Array.from({ length: (DAY_END_MIN - DAY_START_MIN) / 60 }, (_, i) => DAY_START_MIN / 60 + i);

type Props = {
  weekStart: string; // a Sunday, "YYYY-MM-DD"
  today: string;
  bookings: Booking[];
  onSelectDay: (day: string) => void;
};

// Sunday-to-Saturday grid, 06:00-24:00 Israel time, with the active bookings
// as blocks. Tapping a day header or a booking opens that day.
export function WeekCalendar({ weekStart, today, bookings, onSelectDay }: Props) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const active = bookings.filter((b) => ACTIVE_STATUSES.includes(b.status));
  const minuteOf = (iso: string) => {
    const p = jerusalemParts(new Date(iso));
    return p.hour * 60 + p.minute;
  };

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
          {HOURS.map((h) => (
            <Text key={h} style={styles.hour}>
              {String(h).padStart(2, '0')}
            </Text>
          ))}
        </View>
        {days.map((day) => (
          <View key={day} style={styles.column}>
            {HOURS.map((h) => (
              <View key={h} style={styles.cell} />
            ))}
            {active
              .filter((b) => jerusalemParts(new Date(b.starts_at)).day === day)
              .map((b) => {
                const start = minuteOf(b.starts_at);
                const minutes = (Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000;
                return (
                  <Pressable
                    key={b.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatTime(b.starts_at)} ${b.lesson_types?.name ?? ''}`}
                    onPress={() => onSelectDay(day)}
                    style={[
                      styles.block,
                      {
                        top: ((start - DAY_START_MIN) / 60) * HOUR_HEIGHT,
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
  wrap: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  header: { flex: 1, alignItems: 'center', paddingVertical: 6, backgroundColor: colors.surface },
  today: { backgroundColor: '#DDEBFF' },
  headerName: { fontSize: 12, color: colors.muted },
  headerDate: { fontSize: 13, fontWeight: '600', color: colors.text },
  hour: { height: HOUR_HEIGHT, fontSize: 11, color: colors.muted, textAlign: 'center' },
  column: { flex: 1, borderStartWidth: 1, borderColor: colors.border },
  cell: { height: HOUR_HEIGHT, borderTopWidth: 1, borderColor: colors.surface },
  block: { position: 'absolute', left: 1, right: 1, borderRadius: 4, padding: 2 },
  blockText: { fontSize: 10, color: '#fff', fontWeight: '600' },
});
