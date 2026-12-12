import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ErrorState, LoadingState } from '@/components/States';
import { colors, radius, type, ui } from '@/components/theme';
import { getTutor, getTutorPrivate, saveTutor } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LEVELS, REGIONS, SUBJECTS, normalizePaymentUrl, type TutorStatus } from '@/lib/domain';

type Form = {
  display_name: string;
  photo_url: string;
  bio: string;
  subjects: string[];
  levels: string[];
  regions: string[];
  online: boolean;
  in_person: boolean;
  payment_url: string;
  phone: string;
  email: string;
};

const EMPTY: Form = {
  display_name: '',
  photo_url: '',
  bio: '',
  subjects: [],
  levels: [],
  regions: [],
  online: false,
  in_person: false,
  payment_url: '',
  phone: '',
  email: '',
};

const STATUS_COPY: Record<TutorStatus, string> = {
  pending: 'הפרופיל ממתין לאישור מנהל. עד לאישור הוא לא יוצג בחיפוש.',
  approved: 'הפרופיל אושר ומוצג בחיפוש.',
  rejected: 'הפרופיל לא אושר. לפרטים ניתן לפנות למנהל האתר.',
};

function validate(f: Form): string | null {
  if (!f.display_name.trim()) return 'יש להזין שם';
  if (f.photo_url.trim() && !/^https:\/\/\S+$/.test(f.photo_url.trim())) return 'קישור התמונה חייב להתחיל ב-https://';
  if (f.subjects.length === 0) return 'יש לבחור לפחות מקצוע אחד';
  if (f.levels.length === 0) return 'יש לבחור לפחות שלב אחד';
  if (f.regions.length === 0) return 'יש לבחור לפחות אזור אחד';
  if (!f.online && !f.in_person) return 'יש לבחור אונליין ו/או פרונטלי';
  const payment = normalizePaymentUrl(f.payment_url);
  if ('error' in payment) return payment.error;
  if (!f.phone.trim() && !f.email.trim()) return 'יש להזין טלפון או מייל ליצירת קשר';
  return null;
}

function MultiSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={ui.row}>
        {options.map((o) => (
          <Chip
            key={o}
            label={o}
            selected={value.includes(o)}
            onPress={() => onChange(value.includes(o) ? value.filter((v) => v !== o) : [...value, o])}
          />
        ))}
      </View>
    </View>
  );
}

export default function BecomeTutor() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי להצטרף כמורה יש להתחבר." />;
  // Keyed by user so switching accounts drops the previous user's private data.
  return <TutorForm key={session.user.id} userId={session.user.id} email={session.user.email ?? ''} />;
}

function TutorForm({ userId, email }: { userId: string; email: string }) {
  const { refreshRole } = useAuth();
  const [form, setForm] = useState<Form | null>(null);
  const [status, setStatus] = useState<TutorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getTutor(userId), getTutorPrivate(userId)])
      .then(([tutor, priv]) => {
        if (!active) return;
        setStatus(tutor?.status ?? null);
        setForm(
          tutor
            ? {
                display_name: tutor.display_name,
                photo_url: tutor.photo_url ?? '',
                bio: tutor.bio,
                subjects: tutor.subjects,
                levels: tutor.levels,
                regions: tutor.regions,
                online: tutor.online,
                in_person: tutor.in_person,
                payment_url: priv?.payment_url ?? '',
                phone: priv?.phone ?? '',
                email: priv?.email ?? '',
              }
            : { ...EMPTY, email },
        );
      })
      .catch(() => active && setError('לא הצלחנו לטעון את הפרופיל'));
    return () => {
      active = false;
    };
  }, [userId, email]);

  if (!form) {
    return error ? (
      <View style={ui.screen}>
        <ErrorState message={error} />
      </View>
    ) : (
      <LoadingState />
    );
  }

  const update = <K extends keyof Form>(key: K) => (value: Form[K]) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, [key]: value } : f));
  };

  async function submit() {
    if (!form) return;
    const invalid = validate(form);
    setError(invalid);
    const payment = normalizePaymentUrl(form.payment_url);
    if (invalid || 'error' in payment) return;
    setBusy(true);
    try {
      await saveTutor(
        userId,
        {
          display_name: form.display_name.trim(),
          photo_url: form.photo_url.trim() || null,
          bio: form.bio.trim(),
          subjects: form.subjects,
          levels: form.levels,
          regions: form.regions,
          online: form.online,
          in_person: form.in_person,
        },
        {
          payment_url: payment.url,
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
        },
      );
      setForm((f) => (f ? { ...f, payment_url: payment.url } : f));
      setStatus((s) => s ?? 'pending');
      setSaved(true);
      await refreshRole();
    } catch {
      setError('השמירה נכשלה. בדקו את הפרטים ונסו שוב.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>{status ? 'פרופיל המורה שלי' : 'הצטרפות כמורה'}</Text>
        {status ? (
          <Text style={[styles.status, status === 'approved' ? styles.approved : styles.pending]}>
            {STATUS_COPY[status]}
          </Text>
        ) : (
          <Text style={ui.muted}>כל מורה נבדק ומאושר ידנית לפני שהפרופיל מוצג באתר.</Text>
        )}
        {status ? (
          <Link href="/availability" style={ui.link}>
            שעות פעילות, סוגי שיעורים ומחירים
          </Link>
        ) : (
          <Text style={ui.muted}>אחרי השמירה מגדירים שעות פעילות, סוגי שיעורים ומחירים.</Text>
        )}
        <Field label="שם לתצוגה" value={form.display_name} onChangeText={update('display_name')} maxLength={80} />
        <Field
          label="קישור לתמונה (לא חובה)"
          value={form.photo_url}
          onChangeText={update('photo_url')}
          autoCapitalize="none"
          inputMode="url"
          placeholder="https://"
          style={styles.ltr}
        />
        <Field label="קצת עליי" value={form.bio} onChangeText={update('bio')} multiline maxLength={2000} />
        <MultiSelect label="מקצועות" options={SUBJECTS} value={form.subjects} onChange={update('subjects')} />
        <MultiSelect label="שלבים" options={LEVELS} value={form.levels} onChange={update('levels')} />
        <MultiSelect label="אזורים" options={REGIONS} value={form.regions} onChange={update('regions')} />
        <View style={styles.group}>
          <Text style={styles.label}>אופן הלימוד</Text>
          <View style={ui.row}>
            <Chip label="אונליין" selected={form.online} onPress={() => update('online')(!form.online)} />
            <Chip label="פרונטלי" selected={form.in_person} onPress={() => update('in_person')(!form.in_person)} />
          </View>
        </View>
        <Text style={ui.heading}>פרטים פרטיים</Text>
        <Text style={ui.muted}>יוצגו רק לתלמיד/ה שבקשתו/ה אושרה על ידך.</Text>
        <Field
          label="קישור תשלום PayBox או Bit"
          value={form.payment_url}
          onChangeText={update('payment_url')}
          autoCapitalize="none"
          inputMode="url"
          placeholder="https://"
          style={styles.ltr}
        />
        <Field label="טלפון" value={form.phone} onChangeText={update('phone')} inputMode="tel" style={styles.ltr} />
        <Field
          label="מייל"
          value={form.email}
          onChangeText={update('email')}
          inputMode="email"
          autoCapitalize="none"
          style={styles.ltr}
        />
        {error ? <Text style={ui.error}>{error}</Text> : null}
        {saved ? <Text style={ui.success}>נשמר.</Text> : null}
        <Button title={status ? 'שמירה' : 'שליחה לאישור'} onPress={submit} busy={busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  label: { ...type.label, color: colors.text },
  ltr: { textAlign: 'left' },
  status: { ...type.body, fontSize: 15, padding: 12, borderRadius: radius.md, overflow: 'hidden' },
  pending: { backgroundColor: colors.warningTint, color: colors.warning },
  approved: { backgroundColor: colors.successTint, color: colors.success },
});
