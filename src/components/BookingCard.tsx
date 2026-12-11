import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Booking } from '@/lib/api';
import type { BookingStatus } from '@/lib/domain';

import { colors, ui } from './theme';

const STATUS_LABEL: Record<BookingStatus, string> = {
  requested: 'ממתינה לתשובה',
  accepted: 'אושרה',
  declined: 'נדחתה',
};

const STATUS_COLOR: Record<BookingStatus, string> = {
  requested: colors.warning,
  accepted: colors.success,
  declined: colors.danger,
};

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('he-IL', { dateStyle: 'full', timeStyle: 'short' });
}

type Props = { booking: Booking; showTutor?: boolean; children?: ReactNode };

export function BookingCard({ booking, showTutor = true, children }: Props) {
  return (
    <View style={ui.card}>
      {showTutor && booking.tutors ? <Text style={ui.heading}>{booking.tutors.display_name}</Text> : null}
      <Text style={ui.text}>{formatDateTime(booking.starts_at)}</Text>
      <Text style={ui.muted}>{booking.note}</Text>
      <Text style={[styles.status, { color: STATUS_COLOR[booking.status] }]}>
        {STATUS_LABEL[booking.status]}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 14, fontWeight: '600' },
});
