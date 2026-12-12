import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Enter } from '@/components/Enter';
import { Field } from '@/components/Field';
import { backTo, ScreenShell } from '@/components/ScreenShell';
import { Banner, Section } from '@/components/Section';
import { SignInPrompt } from '@/components/SignInPrompt';
import { Skeleton, useShimmer } from '@/components/Skeleton';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { SuccessBurst } from '@/components/SuccessBurst';
import { colors, fonts, radius, space, type, ui } from '@/components/theme';
import { bookSlot, getBooking, getLessonType, getTutor, rescheduleBooking, type BookingResult } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { NOTE_MAX, validateBooking, type LessonType, type Tutor } from '@/lib/domain';
import { formatDate, formatTimeRange } from '@/lib/format';

const browseAction = { title: 'לחיפוש מורים', onPress: () => router.push('/') };

// Server error text -> Hebrew. The slot may have been taken since it was shown.
function bookingError(message: string): string {
  if (/not available|bookings_no_overlap/.test(message)) return 'המועד כבר לא פנוי. חזרו לבחור מועד אחר.';
  if (/cancellation window/.test(message)) return 'עבר מועד הביטול, ולכן אי אפשר להעביר את השיעור.';
  return 'ההזמנה נכשלה. נסו שוב.';
}

// The title depends on the query params, which the static HTML does not know,
// so it stays a placeholder until auth has loaded on the client.
function Shell({ moving, footer, children }: { moving?: boolean; footer?: ReactNode; children: ReactNode }) {
  return (
    <ScreenShell
      title={moving === undefined ? undefined : moving ? 'העברת השיעור' : 'אישור הזמנה'}
      subtitle={moving === undefined ? undefined : moving ? 'בודקים את המועד החדש ומעבירים' : 'בדיקה אחרונה לפני ששולחים'}
      back={backTo('/')}
      footer={footer}>
      {children}
    </ScreenShell>
  );
}

// Same footprint as the summary card.
function SummarySkeleton() {
  const shimmer = useShimmer();
  return (
    <LoadingState label="טוענים את פרטי השיעור">
      <View style={styles.skeletonCard}>
        <View style={styles.who}>
          <Skeleton shimmer={shimmer} style={styles.skeletonAvatar} />
          <View style={styles.whoText}>
            <Skeleton shimmer={shimmer} style={styles.skeletonName} />
            <Skeleton shimmer={shimmer} style={styles.skeletonLine} />
          </View>
        </View>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} shimmer={shimmer} style={styles.skeletonFact} />
        ))}
      </View>
    </LoadingState>
  );
}

export default function BookScreen() {
  const { type, start, reschedule } = useLocalSearchParams<{ type?: string; start?: string; reschedule?: string }>();
  const { session, role, roleLoading, loading } = useAuth();
  if (loading) {
    return (
      <Shell>
        <SummarySkeleton />
      </Shell>
    );
  }
  const moving = !!reschedule;
  if (!session) {
    return (
      <Shell moving={moving}>
        <SignInPrompt message="כדי להזמין שיעור יש להתחבר." />
      </Shell>
    );
  }
  if (roleLoading) {
    return (
      <Shell moving={moving}>
        <SummarySkeleton />
      </Shell>
    );
  }
  // Moving a lesson is allowed for its student, tutor or an admin (checked by the server).
  if (!reschedule && role !== 'student') {
    return (
      <Shell moving={moving}>
        <EmptyState title="רק תלמידים יכולים להזמין שיעורים." action={browseAction} />
      </Shell>
    );
  }
  // A new booking names its lesson type; a moved lesson keeps the one stored on the booking.
  if (!(reschedule || type) || !start || Number.isNaN(Date.parse(start))) {
    return (
      <Shell moving={moving}>
        <EmptyState title="המועד לא נמצא." action={browseAction} />
      </Shell>
    );
  }
  // Keyed by user and slot so a draft never carries over to another account or slot.
  return (
    <Book
      key={`${session.user.id}:${reschedule ? `move:${reschedule}` : type}:${start}`}
      typeId={reschedule ? undefined : type}
      rescheduleId={reschedule}
      start={new Date(start).toISOString()}
      isTutor={role === 'tutor'}
    />
  );
}

type Loaded = { lessonType: LessonType; tutor: Tutor };

// The lesson type a move would use: the one stored on the booking, which the
// reschedule_booking RPC reads. null if the booking is not visible or has none.
async function loadLessonType(typeId?: string, rescheduleId?: string): Promise<LessonType | null> {
  if (!rescheduleId) return typeId ? getLessonType(typeId) : null;
  const booking = await getBooking(rescheduleId);
  return booking?.lesson_type_id ? getLessonType(booking.lesson_type_id) : null;
}

function Book({
  typeId,
  rescheduleId,
  start,
  isTutor,
}: {
  typeId?: string;
  rescheduleId?: string;
  start: string;
  isTutor: boolean;
}) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BookingResult | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const lessonType = await loadLessonType(typeId, rescheduleId);
      const tutor = lessonType ? await getTutor(lessonType.tutor_id) : null;
      return lessonType && tutor ? { lessonType, tutor } : null;
    })().then(
      (loaded) => active && setData(loaded),
      () => active && setLoadFailed(true),
    );
    return () => {
      active = false;
    };
  }, [typeId, rescheduleId]);

  const moving = !!rescheduleId;

  if (result) {
    const backHref = rescheduleId && isTutor ? '/dashboard' : '/my-bookings';
    const confirmed = result.booking_status === 'confirmed';
    return (
      <Shell moving={moving}>
        <Section>
          <SuccessBurst celebrate={confirmed} />
          <Text role="status" style={styles.successText}>
            {confirmed
              ? 'השיעור נקבע! פרטי התשלום ויצירת הקשר מחכים בעמוד השיעורים.'
              : 'ההזמנה נשלחה וממתינה לאישור המורה.'}
          </Text>
          <Button
            title={backHref === '/dashboard' ? 'ללוח המורה' : 'לשיעורים שלי'}
            onPress={() => router.push(backHref)}
            block
          />
        </Section>
      </Shell>
    );
  }

  if (loadFailed) {
    return (
      <Shell moving={moving}>
        <ErrorState message="לא הצלחנו לטעון את פרטי השיעור. נסו שוב מאוחר יותר." />
        <Button title={browseAction.title} variant="secondary" onPress={browseAction.onPress} />
      </Shell>
    );
  }
  if (data === undefined) {
    return (
      <Shell moving={moving}>
        <SummarySkeleton />
      </Shell>
    );
  }
  if (data === null) {
    return (
      <Shell moving={moving}>
        <EmptyState title="סוג השיעור לא נמצא." action={browseAction} />
      </Shell>
    );
  }
  const { lessonType, tutor } = data;
  if (tutor.status !== 'approved') {
    return (
      <Shell moving={moving}>
        <EmptyState title="המורה עדיין לא אושר/ה ולא ניתן להזמין אצלו/ה." action={browseAction} />
      </Shell>
    );
  }
  const end = new Date(Date.parse(start) + lessonType.minutes * 60_000);

  async function submit() {
    const invalid = validateBooking({ note });
    setError(invalid);
    if (invalid) return;
    setBusy(true);
    try {
      setResult(rescheduleId ? await rescheduleBooking(rescheduleId, start) : await bookSlot(lessonType.id, start, note));
    } catch (e) {
      setError(bookingError(e instanceof Error ? e.message : ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell
      moving={moving}
      footer={
        <View style={styles.footer}>
          <View>
            <Text style={styles.footerCaption}>{lessonType.minutes} דקות</Text>
            <Text style={styles.footerPrice}>₪{lessonType.price_ils}</Text>
          </View>
          <View style={styles.flex}>
            <Button title={rescheduleId ? 'העברה למועד הזה' : 'הזמנת השיעור'} onPress={submit} busy={busy} block />
          </View>
        </View>
      }>
      <Enter>
        <Section>
          <View style={styles.who}>
            <Avatar name={tutor.display_name} uri={tutor.photo_url} seed={tutor.id} size={56} />
            <View style={styles.whoText}>
              <Text style={ui.heading} numberOfLines={1}>
                {tutor.display_name}
              </Text>
              <Text style={ui.muted} numberOfLines={1}>
                {lessonType.name} · {lessonType.minutes} דקות
              </Text>
            </View>
          </View>
          <View style={styles.facts}>
            <Fact label="תאריך" value={formatDate(start)} />
            <Fact label="שעה" value={formatTimeRange(start, end)} caption="שעון ישראל" />
            <Fact label="מחיר" value={`₪${lessonType.price_ils}`} strong />
          </View>
        </Section>
      </Enter>
      <Enter index={1}>
        <Section title="מה קורה אחרי">
          <Text style={ui.muted}>
            {tutor.auto_confirm ? 'השיעור ייקבע מיד.' : 'המורה יאשר/תאשר את ההזמנה.'} ביטול או העברה עד{' '}
            {tutor.cancel_window_hours} שעות לפני השיעור. התשלום ישירות למורה ב-PayBox או Bit, אחרי האישור.
          </Text>
        </Section>
      </Enter>
      {rescheduleId ? null : (
        <Enter index={2}>
          <Section>
            <Field
              label="הודעה למורה (לא חובה)"
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={NOTE_MAX}
              placeholder="נושא השיעור, כיתה, מה חשוב לך"
              hint={`${note.trim().length}/${NOTE_MAX}`}
            />
          </Section>
        </Enter>
      )}
      {error ? <Banner tone="danger" message={error} /> : null}
    </Shell>
  );
}

function Fact({ label, value, caption, strong }: { label: string; value: string; caption?: string; strong?: boolean }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <View style={styles.factValueCol}>
        <Text style={strong ? styles.factPrice : styles.factValue}>{value}</Text>
        {caption ? <Text style={styles.factCaption}>{caption}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  whoText: { flex: 1, gap: 2, alignItems: 'flex-start' },
  facts: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  fact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    minHeight: 48,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  factLabel: { ...type.small, color: colors.muted },
  factValueCol: { alignItems: 'flex-end', flexShrink: 1 },
  factValue: { ...type.body, fontWeight: fonts.medium, color: colors.text, textAlign: 'left' },
  factCaption: { ...type.caption, color: colors.muted },
  factPrice: { ...type.price, color: colors.primary },
  successText: { ...type.body, fontWeight: fonts.medium, color: colors.text, textAlign: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  footerCaption: { ...type.caption, color: colors.muted },
  footerPrice: { ...type.price, color: colors.text },
  skeletonCard: {
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
  },
  skeletonAvatar: { width: 56, height: 56, borderRadius: 28 },
  skeletonName: { width: 140, height: 18 },
  skeletonLine: { width: 180, height: 12, marginTop: space.xs },
  skeletonFact: { height: 20 },
});
