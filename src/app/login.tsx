import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { ScreenShell } from '@/components/ScreenShell';
import { Banner, Section } from '@/components/Section';
import { EmptyState, LoadingState } from '@/components/States';
import { ui } from '@/components/theme';
import { sendMagicLink } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function Login() {
  const { session, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <ScreenShell title="התחברות" subtitle="קישור למייל, בלי סיסמה">
        <LoadingState label="טוענים" sections={1} />
      </ScreenShell>
    );
  }

  if (session) {
    return (
      <ScreenShell title="התחברות" subtitle="כבר התחברת">
        <EmptyState
          title={`מחובר/ת כ-${session.user.email}`}
          action={{ title: 'מציאת מורה', onPress: () => router.push('/') }}
        />
      </ScreenShell>
    );
  }

  async function submit() {
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('יש להזין כתובת מייל תקינה');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await sendMagicLink(value);
      setSent(true);
    } catch {
      setError('לא הצלחנו לשלוח את הקישור. נסו שוב בעוד דקה.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenShell title="התחברות" subtitle="קישור למייל, בלי סיסמה">
      {sent ? (
        <Section>
          <Banner tone="success" message="שלחנו לך קישור התחברות למייל" />
          <Text style={ui.muted}>
            פתחו את המייל ולחצו על הקישור כדי להתחבר. יש לפתוח את הקישור באותו דפדפן שבו ביקשתם אותו.
          </Text>
        </Section>
      ) : (
        <Section title="המייל שלך" hint="נשלח אליך קישור התחברות במייל. אין צורך בסיסמה.">
          <Field
            label="מייל"
            value={email}
            onChangeText={setEmail}
            inputMode="email"
            autoCapitalize="none"
            autoComplete="email"
            placeholder="name@example.com"
            error={error ?? undefined}
            style={styles.ltr}
          />
          <Button title="שליחת קישור התחברות" onPress={submit} busy={busy} block />
        </Section>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  ltr: { textAlign: 'left' },
});
