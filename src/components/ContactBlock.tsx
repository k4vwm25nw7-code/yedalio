import { Linking, StyleSheet, Text, View } from 'react-native';

import { formatIsraeliPhone, whatsappLink, type TutorContact } from '@/lib/domain';

import { Button } from './Button';
import { space, ui } from './theme';

// The tutor's public contact details; only the ones given, nothing when none.
export function ContactBlock({ contact }: { contact: TutorContact }) {
  const { phone, email, whatsapp } = contact;
  if (!phone && !email && !whatsapp) return null;
  return (
    <View style={styles.block}>
      <Text style={ui.muted}>יצירת קשר</Text>
      {phone ? (
        <Text style={ui.link} onPress={() => Linking.openURL(`tel:${phone}`)}>
          {/* An LTR isolate keeps the dash-separated number in order inside RTL text. */}
          {`טלפון: ⁦${formatIsraeliPhone(phone)}⁩`}
        </Text>
      ) : null}
      {email ? (
        <Text style={ui.link} onPress={() => Linking.openURL(`mailto:${email}`)}>
          {`מייל: ⁦${email}⁩`}
        </Text>
      ) : null}
      {whatsapp ? (
        <View style={styles.button}>
          <Button title="שלחו הודעה בוואטסאפ" variant="secondary" onPress={() => Linking.openURL(whatsappLink(whatsapp))} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.xs },
  button: { alignItems: 'flex-start', marginTop: space.xs },
});
