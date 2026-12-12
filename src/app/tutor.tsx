import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { ContactBlock } from '@/components/ContactBlock';
import { ReviewList } from '@/components/ReviewList';
import { SlotPicker } from '@/components/SlotPicker';
import { EmptyState, LoadingState } from '@/components/States';
import { modeLabel } from '@/components/TutorCard';
import { ui } from '@/components/theme';
import { getCalendar, getTutor, listReviews, type Calendar, type Review } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { tutorShareUrl, type Tutor } from '@/lib/domain';

function Section({ title, value }: { title: string; value: string }) {
  return (
    <View style={styles.section}>
      <Text style={ui.muted}>{title}</Text>
      <Text style={ui.text}>{value}</Text>
    </View>
  );
}

export default function TutorProfileScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  // Keyed by user and tutor so a sign-out or account switch drops what the
  // previous viewer was allowed to see (e.g. their own pending profile).
  return <TutorProfile key={`${userId ?? ''}:${id ?? ''}`} id={id} />;
}

// Who may book: only signed-in students. Everyone sees the free slots.
function BookingHint() {
  const { session, role, roleLoading, loading } = useAuth();
  if (loading || roleLoading) return null;
  if (!session) return <Text style={ui.muted}>כדי להזמין שיעור יש להתחבר.</Text>;
  if (role !== 'student') return <Text style={ui.muted}>הזמנת שיעורים זמינה לחשבונות תלמיד בלבד.</Text>;
  return null;
}

function CopyLink({ tutorId }: { tutorId: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    const url = tutorShareUrl(window.location.origin, process.env.EXPO_BASE_URL ?? '', tutorId);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <View style={styles.copy}>
      <Button title="העתקת קישור לעמוד" variant="secondary" onPress={copy} />
      {copied === true ? <Text style={ui.success}>הקישור הועתק</Text> : null}
      {copied === false ? <Text style={ui.error}>ההעתקה נכשלה</Text> : null}
    </View>
  );
}

type Loaded = { tutor: Tutor; calendar: Calendar; reviews: Review[] };

function TutorProfile({ id }: { id?: string }) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [typeId, setTypeId] = useState<string | null>(null);

  // Static HTML is rendered without query params, so the first client render
  // must also be the loading state; a missing id resolves to "not found".
  useEffect(() => {
    let active = true;
    (async () => {
      const tutor = id ? await getTutor(id) : null;
      if (!tutor) return null;
      const [calendar, reviews] = await Promise.all([getCalendar(tutor.id), listReviews(tutor.id)]);
      return { tutor, calendar, reviews };
    })().then(
      (loaded) => active && setData(loaded),
      () => active && setData(null),
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (data === null) {
    return (
      <View style={ui.screen}>
        <EmptyState title="המורה לא נמצא/ה." />
      </View>
    );
  }
  if (data === undefined) return <LoadingState />;

  const { tutor, calendar, reviews } = data;
  const lessonType = calendar.lessonTypes.find((t) => t.id === typeId) ?? calendar.lessonTypes[0];

  return (
    <ScrollView>
      <View style={ui.screen}>
        <View style={styles.photo}>
          <Avatar name={tutor.display_name} uri={tutor.photo_url} size={120} />
        </View>
        <Text style={ui.title}>{tutor.display_name}</Text>
        {tutor.bio ? <Text style={ui.text}>{tutor.bio}</Text> : null}
        <Section title="מקצועות" value={tutor.subjects.join(', ')} />
        <Section title="שלבים" value={tutor.levels.join(', ')} />
        <Section title="אזורים" value={tutor.regions.join(', ')} />
        <Section title="אופן הלימוד" value={modeLabel(tutor)} />
        <ContactBlock contact={tutor} />
        <CopyLink tutorId={tutor.id} />

        <Text style={ui.heading}>בחירת מועד</Text>
        {tutor.status !== 'approved' ? (
          <Text style={ui.muted}>הפרופיל ממתין לאישור מנהל ואינו מוצג לציבור.</Text>
        ) : !lessonType ? (
          <EmptyState title="המורה עדיין לא הגדיר/ה סוגי שיעורים." />
        ) : (
          <>
            <View style={ui.row}>
              {calendar.lessonTypes.map((t) => (
                <Chip
                  key={t.id}
                  label={`${t.name} · ${t.minutes} דק׳ · ₪${t.price_ils}`}
                  selected={t.id === lessonType.id}
                  onPress={() => setTypeId(t.id)}
                />
              ))}
            </View>
            <BookingHint />
            <SlotPicker
              tutorId={tutor.id}
              settings={tutor}
              lessonType={lessonType}
              rules={calendar.rules}
              timeOff={calendar.timeOff}
              onSelect={(start) => router.push({ pathname: '/book', params: { type: lessonType.id, start } })}
            />
            <Text style={ui.muted}>
              {tutor.auto_confirm ? 'השיעור נקבע מיד עם ההזמנה.' : 'המורה מאשר/ת כל הזמנה.'} ביטול עד{' '}
              {tutor.cancel_window_hours} שעות לפני השיעור. פרטי התשלום יוצגו לאחר אישור השיעור.
            </Text>
          </>
        )}

        <ReviewList reviews={reviews} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  photo: { alignSelf: 'center' },
  section: { gap: 2 },
  copy: { gap: 4, alignItems: 'flex-start' },
});
