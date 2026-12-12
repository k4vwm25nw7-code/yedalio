import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { Field } from '@/components/Field';
import { SignInPrompt } from '@/components/SignInPrompt';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import { colors, fonts, radius, type, ui } from '@/components/theme';
import {
  addLessonType,
  addRule,
  addTimeOff,
  deleteLessonType,
  deleteRule,
  deleteTimeOff,
  getCalendar,
  getTutor,
  saveSettings,
  updateLessonType,
  updateRule,
  updateTimeOff,
  type Calendar,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatTimeOfDay,
  LESSON_MINUTES,
  parseDay,
  parseTimeOfDay,
  SETTINGS_LIMITS,
  validateSettings,
  WEEKDAYS,
  type AvailabilityRule,
  type LessonType,
  type NumericSetting,
  type TimeOff,
  type Tutor,
  type TutorSettings,
} from '@/lib/domain';

// lesson_types.price_ils is a Postgres integer; any positive value is valid (as in v1).
const MAX_PRICE_ILS = 2147483647;

export default function AvailabilityScreen() {
  const { session, loading } = useAuth();
  if (loading) return null;
  if (!session) return <SignInPrompt message="כדי לנהל את היומן יש להתחבר." />;
  // Keyed by user so switching accounts drops the previous user's data.
  return <Availability key={session.user.id} userId={session.user.id} />;
}

type Data = { tutor: Tutor | null; calendar: Calendar };

const fetchData = async (userId: string): Promise<Data> => {
  const [tutor, calendar] = await Promise.all([getTutor(userId), getCalendar(userId)]);
  return { tutor, calendar };
};

// Database errors -> Hebrew.
function saveError(e: unknown): string {
  const message = e instanceof Error ? e.message : '';
  if (/availability_rules_no_overlap/.test(message)) return 'הטווח חופף לטווח קיים באותו יום.';
  if (/used by an upcoming booking/.test(message)) return 'יש שיעורים קרובים מסוג זה, ולכן אי אפשר למחוק אותו. אפשר לערוך אותו.';
  return 'השמירה נכשלה. בדקו את הערכים ונסו שוב.';
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`מחיקת ${label}`} onPress={onPress} hitSlop={8}>
      <Text style={styles.remove}>✕</Text>
    </Pressable>
  );
}

function EditButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`עריכת ${label}`} onPress={onPress} hitSlop={8}>
      <Text style={styles.edit}>✎</Text>
    </Pressable>
  );
}

// Add/save button, plus a cancel button while editing an existing row.
function FormButtons({ editing, onSubmit, onCancel }: { editing: boolean; onSubmit: () => void; onCancel: () => void }) {
  return (
    <View style={ui.row}>
      <Button title={editing ? 'שמירה' : 'הוספה'} variant="secondary" onPress={onSubmit} />
      {editing ? <Button title="ביטול עריכה" variant="secondary" onPress={onCancel} /> : null}
    </View>
  );
}

function Availability({ userId }: { userId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchData(userId).then(
      (loaded) => active && setData(loaded),
      () => active && setError('לא הצלחנו לטעון את היומן'),
    );
    return () => {
      active = false;
    };
  }, [userId]);

  if (!data) {
    return error ? (
      <View style={ui.screen}>
        <ErrorState message={error} />
      </View>
    ) : (
      <LoadingState />
    );
  }
  if (!data.tutor) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>עדיין אין לך פרופיל מורה.</Text>
        <Link href="/become-tutor" style={ui.link}>
          הצטרפות כמורה
        </Link>
      </View>
    );
  }

  // Runs a write, then reloads. Returns whether it succeeded.
  async function run(write: () => Promise<void>): Promise<boolean> {
    setError(null);
    try {
      await write();
      setData(await fetchData(userId));
      return true;
    } catch (e) {
      setError(saveError(e));
      return false;
    }
  }

  return (
    <ScrollView>
      <View style={ui.screen}>
        <Text style={ui.title}>זמינות ויומן</Text>
        <Text style={ui.muted}>כל השעות לפי שעון ישראל.</Text>
        {error ? <Text style={ui.error}>{error}</Text> : null}
        <WeeklyHours userId={userId} calendar={data.calendar} run={run} />
        <LessonTypes userId={userId} calendar={data.calendar} run={run} />
        <DaysOff userId={userId} calendar={data.calendar} run={run} />
        <Rules key={JSON.stringify(settingsOf(data.tutor))} userId={userId} tutor={data.tutor} run={run} />
      </View>
    </ScrollView>
  );
}

type SectionProps = { userId: string; calendar: Calendar; run: (write: () => Promise<void>) => Promise<boolean> };

function WeeklyHours({ userId, calendar, run }: SectionProps) {
  const [weekday, setWeekday] = useState(0);
  const [from, setFrom] = useState('16:00');
  const [to, setTo] = useState('20:00');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  function edit(r: AvailabilityRule) {
    setEditingId(r.id);
    setWeekday(r.weekday);
    setFrom(formatTimeOfDay(r.start_min));
    setTo(formatTimeOfDay(r.end_min));
    setInvalid(null);
  }

  async function submit() {
    const start = parseTimeOfDay(from);
    const end = parseTimeOfDay(to);
    if (start === null || end === null) {
      setInvalid('שעה בפורמט HH:MM, ברבעי שעה, בין 06:00 ל-24:00');
      return;
    }
    if (start >= end) {
      setInvalid('שעת הסיום חייבת להיות אחרי שעת ההתחלה');
      return;
    }
    setInvalid(null);
    const range = { weekday, start_min: start, end_min: end };
    const saved = await run(() => (editingId ? updateRule(editingId, range) : addRule({ tutor_id: userId, ...range })));
    if (saved) setEditingId(null);
  }

  return (
    <View style={styles.section}>
      <Text style={ui.heading}>שעות פעילות שבועיות</Text>
      <Text style={ui.muted}>אפשר כמה טווחים ביום; הזמן שביניהם הוא הפסקה.</Text>
      {WEEKDAYS.map((name, day) => {
        const ranges = calendar.rules.filter((r) => r.weekday === day);
        return (
          <View key={name} style={styles.weekday}>
            <Text style={styles.weekdayName}>{name}</Text>
            <View style={[ui.row, styles.flex]}>
              {ranges.length === 0 ? <Text style={ui.muted}>סגור</Text> : null}
              {ranges.map((r) => (
                <View key={r.id} style={styles.pill}>
                  <Text style={styles.pillText}>
                    {formatTimeOfDay(r.start_min)}–{formatTimeOfDay(r.end_min)}
                  </Text>
                  <EditButton label="טווח" onPress={() => edit(r)} />
                  <RemoveButton label="טווח" onPress={() => run(() => deleteRule(r.id))} />
                </View>
              ))}
            </View>
          </View>
        );
      })}
      <View style={ui.card}>
        <Text style={styles.label}>{editingId ? 'עריכת טווח' : 'הוספת טווח'}</Text>
        <View style={ui.row}>
          {WEEKDAYS.map((name, day) => (
            <Chip key={name} label={name} selected={weekday === day} onPress={() => setWeekday(day)} />
          ))}
        </View>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <Field label="משעה" value={from} onChangeText={setFrom} placeholder="16:00" style={styles.ltr} />
          </View>
          <View style={styles.flex}>
            <Field label="עד שעה" value={to} onChangeText={setTo} placeholder="20:00" style={styles.ltr} />
          </View>
        </View>
        {invalid ? <Text style={ui.error}>{invalid}</Text> : null}
        <FormButtons editing={editingId !== null} onSubmit={submit} onCancel={() => setEditingId(null)} />
      </View>
    </View>
  );
}

function LessonTypes({ userId, calendar, run }: SectionProps) {
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [price, setPrice] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  function edit(t: LessonType) {
    setEditingId(t.id);
    setName(t.name);
    setMinutes(t.minutes);
    setPrice(String(t.price_ils));
    setInvalid(null);
  }

  function reset() {
    setEditingId(null);
    setName('');
    setPrice('');
  }

  async function submit() {
    if (!name.trim()) {
      setInvalid('יש לתת שם לסוג השיעור');
      return;
    }
    if (!/^\d+$/.test(price) || Number(price) < 1 || Number(price) > MAX_PRICE_ILS) {
      setInvalid('יש להזין מחיר בשקלים, במספר שלם');
      return;
    }
    setInvalid(null);
    const values = { name: name.trim(), minutes, price_ils: Number(price) };
    const saved = await run(() =>
      editingId ? updateLessonType(editingId, values) : addLessonType({ tutor_id: userId, ...values }),
    );
    if (saved) reset();
  }

  return (
    <View style={styles.section}>
      <Text style={ui.heading}>סוגי שיעורים ומחירים</Text>
      {calendar.lessonTypes.length === 0 ? (
        <EmptyState title="אין עדיין סוגי שיעורים; בלעדיהם אי אפשר להזמין אצלך." />
      ) : null}
      {calendar.lessonTypes.map((t) => (
        <View key={t.id} style={[ui.card, styles.line]}>
          <Text style={ui.text}>
            {t.name} · {t.minutes} דקות · ₪{t.price_ils}
          </Text>
          <View style={ui.row}>
            <EditButton label={t.name} onPress={() => edit(t)} />
            <RemoveButton label={t.name} onPress={() => run(() => deleteLessonType(t.id))} />
          </View>
        </View>
      ))}
      <View style={ui.card}>
        <Text style={styles.label}>{editingId ? 'עריכת סוג שיעור' : 'הוספת סוג שיעור'}</Text>
        <Field label="שם" value={name} onChangeText={setName} maxLength={60} placeholder="שיעור פרטי" />
        <Text style={styles.label}>משך (דקות)</Text>
        <View style={ui.row}>
          {LESSON_MINUTES.map((m) => (
            <Chip key={m} label={String(m)} selected={minutes === m} onPress={() => setMinutes(m)} />
          ))}
        </View>
        <Field label="מחיר (₪)" value={price} onChangeText={setPrice} inputMode="numeric" />
        {invalid ? <Text style={ui.error}>{invalid}</Text> : null}
        <FormButtons editing={editingId !== null} onSubmit={submit} onCancel={reset} />
      </View>
    </View>
  );
}

function DaysOff({ userId, calendar, run }: SectionProps) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);

  function edit(t: TimeOff) {
    setEditingId(t.id);
    setFirst(t.first_day);
    setLast(t.last_day === t.first_day ? '' : t.last_day);
    setInvalid(null);
  }

  function reset() {
    setEditingId(null);
    setFirst('');
    setLast('');
  }

  async function submit() {
    const firstDay = parseDay(first);
    const lastDay = last.trim() ? parseDay(last) : firstDay;
    if (!firstDay || !lastDay) {
      setInvalid('תאריך בפורמט YYYY-MM-DD');
      return;
    }
    if (lastDay < firstDay) {
      setInvalid('תאריך הסיום חייב להיות אחרי תאריך ההתחלה');
      return;
    }
    setInvalid(null);
    const range = { first_day: firstDay, last_day: lastDay };
    const saved = await run(() => (editingId ? updateTimeOff(editingId, range) : addTimeOff({ tutor_id: userId, ...range })));
    if (saved) reset();
  }

  return (
    <View style={styles.section}>
      <Text style={ui.heading}>ימי חופש</Text>
      {calendar.timeOff.length === 0 ? <EmptyState title="אין ימי חופש מתוכננים." /> : null}
      {calendar.timeOff.map((t) => (
        <View key={t.id} style={[ui.card, styles.line]}>
          <Text style={ui.text}>{t.first_day === t.last_day ? t.first_day : `${t.first_day} – ${t.last_day}`}</Text>
          <View style={ui.row}>
            <EditButton label="ימי חופש" onPress={() => edit(t)} />
            <RemoveButton label="ימי חופש" onPress={() => run(() => deleteTimeOff(t.id))} />
          </View>
        </View>
      ))}
      <View style={ui.card}>
        <View style={styles.pair}>
          <View style={styles.flex}>
            <Field label="מתאריך" value={first} onChangeText={setFirst} placeholder="YYYY-MM-DD" style={styles.ltr} />
          </View>
          <View style={styles.flex}>
            <Field
              label="עד תאריך (לא חובה)"
              value={last}
              onChangeText={setLast}
              placeholder="YYYY-MM-DD"
              style={styles.ltr}
            />
          </View>
        </View>
        {invalid ? <Text style={ui.error}>{invalid}</Text> : null}
        <FormButtons editing={editingId !== null} onSubmit={submit} onCancel={reset} />
      </View>
    </View>
  );
}

const settingsOf = (t: Tutor): TutorSettings => ({
  buffer_min: t.buffer_min,
  horizon_days: t.horizon_days,
  min_notice_hours: t.min_notice_hours,
  cancel_window_hours: t.cancel_window_hours,
  auto_confirm: t.auto_confirm,
});

function Rules({ userId, tutor, run }: { userId: string; tutor: Tutor; run: SectionProps['run'] }) {
  const initial = settingsOf(tutor);
  const [values, setValues] = useState<Record<NumericSetting, string>>({
    buffer_min: String(initial.buffer_min),
    horizon_days: String(initial.horizon_days),
    min_notice_hours: String(initial.min_notice_hours),
    cancel_window_hours: String(initial.cancel_window_hours),
  });
  const [autoConfirm, setAutoConfirm] = useState(initial.auto_confirm);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    const settings: TutorSettings = {
      buffer_min: Number(values.buffer_min),
      horizon_days: Number(values.horizon_days),
      min_notice_hours: Number(values.min_notice_hours),
      cancel_window_hours: Number(values.cancel_window_hours),
      auto_confirm: autoConfirm,
    };
    const problem = Object.values(values).some((v) => !/^\d+$/.test(v.trim()))
      ? 'יש להזין מספרים שלמים'
      : validateSettings(settings);
    setInvalid(problem);
    if (problem) return;
    setSaved(await run(() => saveSettings(userId, settings)));
  }

  return (
    <View style={styles.section}>
      <Text style={ui.heading}>כללי הזמנה</Text>
      {(Object.keys(SETTINGS_LIMITS) as NumericSetting[]).map((key) => (
        <Field
          key={key}
          label={SETTINGS_LIMITS[key].label}
          value={values[key]}
          onChangeText={(v) => {
            setSaved(false);
            setValues((old) => ({ ...old, [key]: v }));
          }}
          inputMode="numeric"
          hint={`${SETTINGS_LIMITS[key].min}–${SETTINGS_LIMITS[key].max}`}
        />
      ))}
      <Text style={styles.label}>אישור הזמנות</Text>
      <View style={ui.row}>
        <Chip label="אישור ידני" selected={!autoConfirm} onPress={() => setAutoConfirm(false)} />
        <Chip label="אישור אוטומטי" selected={autoConfirm} onPress={() => setAutoConfirm(true)} />
      </View>
      {invalid ? <Text style={ui.error}>{invalid}</Text> : null}
      {saved ? <Text style={ui.success}>נשמר.</Text> : null}
      <Button title="שמירת הכללים" onPress={save} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8, marginTop: 8 },
  label: { ...type.label, color: colors.text },
  weekday: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  weekdayName: { ...type.body, width: 52, fontSize: 15, fontWeight: fonts.medium, color: colors.text },
  flex: { flex: 1 },
  pair: { flexDirection: 'row', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.primaryTint,
  },
  pillText: { ...type.small, fontWeight: fonts.medium, color: colors.primary, writingDirection: 'ltr' },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  remove: { ...type.body, color: colors.danger, paddingHorizontal: 4 },
  edit: { ...type.body, color: colors.primary, paddingHorizontal: 4 },
  ltr: { textAlign: 'left' },
});
