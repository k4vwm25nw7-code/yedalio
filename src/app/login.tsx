import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { ui } from '@/components/theme';
import { sendMagicLink } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function Login() {
  const { session } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) {
    return (
      <View style={ui.screen}>
        <Text style={ui.text}>מחובר/ת כ-{session.user.email}</Text>
      </View>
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
    <View style={ui.screen}>
      <Text style={ui.title}>התחברות</Text>
      {sent ? (
        <>
          <Text style={ui.success}>שלחנו לך קישור התחברות למייל</Text>
          <Text style={ui.muted}>פתחו את המייל ולחצו על הקישור כדי להתחבר. יש לפתוח את הקישור באותו דפדפן שבו ביקשתם אותו.</Text>
        </>
      ) : (
        <>
          <Text style={ui.muted}>נשלח אליך קישור התחברות במייל. אין צורך בסיסמה.</Text>
          <Field
            label="מייל"
            value={email}
            onChangeText={setEmail}
            inputMode="email"
            autoCapitalize="none"
            autoComplete="email"
            placeholder="name@example.com"
            style={{ textAlign: 'left' }}
          />
          {error ? <Text style={ui.error}>{error}</Text> : null}
          <Button title="שליחת קישור התחברות" onPress={submit} busy={busy} />
        </>
      )}
    </View>
  );
}
