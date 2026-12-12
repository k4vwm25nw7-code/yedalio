import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Booking } from '@/lib/api';
import type { BookingStatus } from '@/lib/domain';
import { formatDate, formatTimeRange } from '@/lib/format';

import { colors, ui } from './theme';

export const STATUS_LABEL: Record<BookingStatus, string> = {
  pending: 'ממתין לאישור המורה',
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

type Props = { booking: Booking; showTutor?: boolean; children?: ReactNode };

export function BookingCard({ booking, showTutor = true, children }: Props) {
  return (
    <View style={ui.card}>
      {showTutor && booking.tutors ? <Text style={ui.heading}>{booking.tutors.display_name}</Text> : null}
      <Text style={ui.text}>
        {formatDate(booking.starts_at)}, {formatTimeRange(booking.starts_at, booking.ends_at)}
      </Text>
      {booking.lesson_types ? <Text style={ui.muted}>{booking.lesson_types.name}</Text> : null}
      {booking.note ? <Text style={ui.muted}>{booking.note}</Text> : null}
      <Text style={[styles.status, { color: STATUS_COLOR[booking.status] }]}>{STATUS_LABEL[booking.status]}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 14, fontWeight: '600' },
});
