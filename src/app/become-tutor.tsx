import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { ErrorState, LoadingState } from '@/components/States';
import { colors, radius, space, type, ui } from '@/components/theme';
import { getTutor, getTutorPrivate, removeAvatar, saveTutor } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { AvatarError, chooseAndUploadAvatar } from '@/lib/avatar';
import {
  formatIsraeliPhone,
  LEVELS,
  MUSIC_LEVELS,
  MUSIC_SUBJECTS,
  normalizeEmail,
  normalizeIsraeliPhone,
  normalizePaymentUrl,
  REGIONS,
  SUBJECTS,
  subjectLevelError,
  type TutorContact,
  type TutorStatus,
} from '@/lib/domain';

type Form = {
  display_name: string;
  bio: string;
  subjects: string[];
  levels: string[];
  regions: string[];
  online: boolean;
  in_person: boolean;
  payment_url: string;
  phone: string;
  email: string;
  whatsapp: string;
  // The WhatsApp number is the phone number.
  whatsapp_same: boolean;
};

const EMPTY: Form = {
  display_name: '',
  bio: '',
  subjects: [],
  levels: [],
  regions: [],
  online: false,
  in_person: false,
  payment_url: '',
  phone: '',
  email: '',
  whatsapp: '',
  whatsapp_same: true,
};

const STATUS_COPY: Record<TutorStatus, string> = {
  pending: 'הפרופיל ממתין לאישור מנהל. עד לאישור הוא לא יוצג בחיפוש.',
  approved: 'הפרופיל אושר ומוצג בחיפוש.',
  rejected: 'הפרופיל לא אושר. לפרטים ניתן לפנות למנהל האתר.',
};

function validate(f: Form): string | null {
  if (!f.display_name.trim()) return 'יש להזין שם';
  const vocabulary = subjectLevelError(f.subjects, f.levels);
  if (vocabulary) return vocabulary;
  if (f.regions.length === 0) return 'יש לבחור לפחות אזור אחד';
  if (!f.online && !f.in_person) return 'יש לבחור אונליין ו/או פרונטלי';
  return null;
}

// The tutor stores one subjects list and one levels list. Each group edits
// only its own vocabulary and leaves the other domain's values in place.
function valuesIn(all: readonly string[], group: readonly string[]): string[] {
  return all.filter((v) => group.some((item) => item === v));
}

function replaceGroup(all: readonly string[], group: readonly string[], next: string[]): string[] {
  return [...all.filter((v) => !group.some((item) => item === v)), ...next];
}

type Parsed = { payment_url: string } & TutorContact;
type FieldErrors = Partial<Record<'payment_url' | 'phone' | 'email' | 'whatsapp', string>>;

// The values to save, or a message per invalid field. Contact fields are optional.
function parseFields(f: Form): { values: Parsed } | { errors: FieldErrors } {
  const errors: FieldErrors = {};
  const payment = normalizePaymentUrl(f.payment_url);
  if ('error' in payment) errors.payment_url = payment.error;
  const phone = f.phone.trim() ? normalizeIsraeliPhone(f.phone) : null;
  if (phone && 'error' in phone) errors.phone = phone.error;
  const email = f.email.trim() ? normalizeEmail(f.email) : null;
  if (email && 'error' in email) errors.email = email.error;
  const whatsapp = !f.whatsapp_same && f.whatsapp.trim() ? normalizeIsraeliPhone(f.whatsapp) : null;
  if (whatsapp && 'error' in whatsapp) errors.whatsapp = whatsapp.error;
  if ('error' in payment || Object.keys(errors).length > 0) return { errors };
  const phoneValue = phone && 'phone' in phone ? phone.phone : null;
  return {
    values: {
      payment_url: payment.url,
      phone: phoneValue,
      email: email && 'email' in email ? email.email : null,
      whatsapp: f.whatsapp_same ? phoneValue : whatsapp && 'phone' in whatsapp ? whatsapp.phone : null,
    },
  };
}

function Checkbox({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      style={styles.checkRow}>
      <View style={[styles.checkBox, value && styles.checkBoxOn]}>
        {value ? <Text style={styles.checkMark}>✓</Text> : null}
      </View>
      <Text style={ui.text}>{label}</Text>
    </Pressable>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <Text style={ui.error}>{message}</Text> : null;
}

// Upload and removal save at once; they need an existing tutor profile
// (storage policies check the tutor role).
function PhotoPicker({ userId, name, photoUrl, onChange }: {
  userId: string;
  name: string;
  photoUrl: string | null;
  onChange: (url: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof AvatarError ? e.message : 'עדכון התמונה נכשל. נסו שוב.');
    } finally {
      setBusy(false);
    }
  }

  const replace = () =>
    run(async () => {
      const url = await chooseAndUploadAvatar(userId);
      if (url) onChange(url);
    });
  const remove = () =>
    run(async () => {
      await removeAvatar(userId);
      onChange(null);
    });

  return (
    <View style={styles.group}>
      <Text style={styles.label}>תמונת פרופיל (לא חובה)</Text>
      <View style={styles.photoRow}>
        <Avatar name={name || '?'} uri={photoUrl} size={72} />
        <Button title="החלפת תמונה" variant="secondary" onPress={replace} busy={busy} />
        {photoUrl ? <Button title="הסרה" variant="ghost" onPress={remove} disabled={busy} /> : null}
      </View>
      <Text style={ui.muted}>JPEG, PNG או WebP. התמונה נחתכת לריבוע ומוצגת לכולם.</Text>
      <FieldError message={error ?? undefined} />
    </View>
  );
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
  return <TutorForm key={session.user.id} userId={session.user.id} />;
}

function TutorForm({ userId }: { userId: string }) {
  const { refreshRole } = useAuth();
  const [form, setForm] = useState<Form | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<TutorStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getTutor(userId), getTutorPrivate(userId)])
      .then(([tutor, priv]) => {
        if (!active) return;
        setStatus(tutor?.status ?? null);
        setPhotoUrl(tutor?.photo_url ?? null);
        setForm(
          tutor
            ? {
                display_name: tutor.display_name,
                bio: tutor.bio,
                subjects: tutor.subjects,
                levels: tutor.levels,
                regions: tutor.regions,
                online: tutor.online,
                in_person: tutor.in_person,
                payment_url: priv?.payment_url ?? '',
                phone: tutor.phone ? formatIsraeliPhone(tutor.phone) : '',
                email: tutor.email ?? '',
                // Starts on when both are equal, including both empty.
                whatsapp_same: tutor.whatsapp === tutor.phone,
                whatsapp: tutor.whatsapp && tutor.whatsapp !== tutor.phone ? formatIsraeliPhone(tutor.whatsapp) : '',
              }
            : EMPTY,
        );
      })
      .catch(() => active && setError('לא הצלחנו לטעון את הפרופיל'));
    return () => {
      active = false;
    };
  }, [userId]);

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
    const parsed = parseFields(form);
    setFieldErrors('errors' in parsed ? parsed.errors : {});
    setError(invalid ?? ('errors' in parsed ? 'יש לתקן את השדות המסומנים' : null));
    if (invalid || 'errors' in parsed) return;
    const { payment_url, ...contact } = parsed.values;
    setBusy(true);
    try {
      await saveTutor(
        userId,
        {
          display_name: form.display_name.trim(),
          bio: form.bio.trim(),
          subjects: form.subjects,
          levels: form.levels,
          regions: form.regions,
          online: form.online,
          in_person: form.in_person,
          ...contact,
        },
        { payment_url },
      );
      setForm((f) =>
        f
          ? {
              ...f,
              payment_url,
              phone: contact.phone ? formatIsraeliPhone(contact.phone) : '',
              email: contact.email ?? '',
              whatsapp: contact.whatsapp && contact.whatsapp !== contact.phone ? formatIsraeliPhone(contact.whatsapp) : '',
              whatsapp_same: contact.whatsapp === contact.phone,
            }
          : f,
      );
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
        {status ? (
          <PhotoPicker userId={userId} name={form.display_name} photoUrl={photoUrl} onChange={setPhotoUrl} />
        ) : (
          <Text style={ui.muted}>אחרי השמירה אפשר להוסיף תמונת פרופיל.</Text>
        )}
        <Field label="קצת עליי" value={form.bio} onChangeText={update('bio')} multiline maxLength={2000} />
        <MultiSelect
          label="מקצועות"
          options={SUBJECTS}
          value={valuesIn(form.subjects, SUBJECTS)}
          onChange={(next) => update('subjects')(replaceGroup(form.subjects, SUBJECTS, next))}
        />
        <MultiSelect
          label="שלבים"
          options={LEVELS}
          value={valuesIn(form.levels, LEVELS)}
          onChange={(next) => update('levels')(replaceGroup(form.levels, LEVELS, next))}
        />
        <MultiSelect
          label="כלי נגינה"
          options={MUSIC_SUBJECTS}
          value={valuesIn(form.subjects, MUSIC_SUBJECTS)}
          onChange={(next) => update('subjects')(replaceGroup(form.subjects, MUSIC_SUBJECTS, next))}
        />
        <MultiSelect
          label="רמות נגינה"
          options={MUSIC_LEVELS}
          value={valuesIn(form.levels, MUSIC_LEVELS)}
          onChange={(next) => update('levels')(replaceGroup(form.levels, MUSIC_LEVELS, next))}
        />
        <MultiSelect label="אזורים" options={REGIONS} value={form.regions} onChange={update('regions')} />
        <View style={styles.group}>
          <Text style={styles.label}>אופן הלימוד</Text>
          <View style={ui.row}>
            <Chip label="אונליין" selected={form.online} onPress={() => update('online')(!form.online)} />
            <Chip label="פרונטלי" selected={form.in_person} onPress={() => update('in_person')(!form.in_person)} />
          </View>
        </View>
        <Text style={ui.heading}>פרטי קשר (מוצגים לכולם)</Text>
        <Text style={ui.muted}>לא חובה. מוצגים בעמוד הפרופיל שלך לאחר אישורו.</Text>
        <Field
          label="טלפון נייד"
          value={form.phone}
          onChangeText={update('phone')}
          inputMode="tel"
          placeholder="050-1234567"
          style={styles.ltr}
        />
        <FieldError message={fieldErrors.phone} />
        <Checkbox label="זה גם מספר הוואטסאפ שלי" value={form.whatsapp_same} onChange={update('whatsapp_same')} />
        {form.whatsapp_same ? null : (
          <>
            <Field
              label="וואטסאפ"
              value={form.whatsapp}
              onChangeText={update('whatsapp')}
              inputMode="tel"
              placeholder="050-1234567"
              style={styles.ltr}
            />
            <FieldError message={fieldErrors.whatsapp} />
          </>
        )}
        <Field
          label="מייל"
          value={form.email}
          onChangeText={update('email')}
          inputMode="email"
          autoCapitalize="none"
          style={styles.ltr}
        />
        <FieldError message={fieldErrors.email} />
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
        <FieldError message={fieldErrors.payment_url} />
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
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm / 2,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkMark: { ...type.label, color: colors.onPrimary },
  status: { ...type.body, fontSize: 15, padding: 12, borderRadius: radius.md, overflow: 'hidden' },
  pending: { backgroundColor: colors.warningTint, color: colors.warning },
  approved: { backgroundColor: colors.successTint, color: colors.success },
});
