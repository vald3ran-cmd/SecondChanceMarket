import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Shield } from 'lucide-react-native';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';

const SECTIONS = [
  { title: '1. Titolare del Trattamento', body: 'Second Chance Market è il titolare del trattamento dei tuoi dati personali.\n\nPer domande sulla privacy, contattaci a: support@secondchancemarket.store' },
  { title: '2. Dati Personali Raccolti', body: 'Raccogliamo i seguenti dati personali:\n\n• Dati di Registrazione: Email, password (crittografata), nome, foto profilo\n• Dati di Localizzazione: Zona selezionata, coordinate GPS (solo con tuo consenso)\n• Dati di Transazione: Articoli venduti/comprati, prezzi, date, cronologia acquisti\n• Dati di Spedizione: Nome, indirizzo e telefono, solo se scegli la spedizione. Li inserisci nella pagina di pagamento di Stripe\n• Dati di Comunicazione: Messaggi, chat, valutazioni, recensioni\n• Dati Tecnici: Indirizzo IP, tipo di dispositivo, sistema operativo, log di accesso, identificativo per le notifiche push (se le attivi)\n• Dati di Pagamento: Informazioni di pagamento (elaborate da Stripe, non archiviate da noi)' },
  { title: '3. Base Legale del Trattamento', body: 'Trattiamo i tuoi dati sulla base di:\n\n• Consenso: Hai dato il tuo consenso esplicito (es: geolocalizzazione)\n• Contratto: Il trattamento è necessario per eseguire il contratto con te (es: transazioni)\n• Obbligo Legale: Siamo obbligati per legge (es: antiriciclaggio)\n• Interesse Legittimo: Abbiamo un interesse legittimo (es: sicurezza della piattaforma)' },
  { title: '4. Finalità del Trattamento', body: 'Utilizziamo i tuoi dati per:\n\n• Creare e gestire il tuo account\n• Elaborare transazioni e pagamenti\n• Fornire il servizio di marketplace\n• Comunicare con te (notifiche, supporto)\n• Prevenire frodi e abusi\n• Migliorare la piattaforma\n• Conformarsi agli obblighi legali\n• Analisi e statistiche (dati anonimizzati)' },
  { title: '5. Condivisione dei Dati', body: 'Condividiamo i tuoi dati con:\n\n• Stripe: Per l\'elaborazione dei pagamenti (conforme GDPR)\n• MongoDB: Per l\'archiviazione sicura dei dati (conforme GDPR)\n• Expo, Apple e Google: Per recapitare le notifiche push\n• Il venditore: Se scegli la spedizione vede nome, indirizzo e telefono per inviarti il pacco, fino alla fine della vendita\n• Autorità Competenti: Se richiesto per legge\n• Fornitori di Servizi: Solo se necessario e con accordi di protezione dei dati\n\nNon vendiamo mai i tuoi dati a terzi.' },
  { title: '6. Diritti dell\'Utente (GDPR)', body: 'Hai il diritto di:\n\n• Accesso: Richiedere una copia dei tuoi dati personali\n• Rettifica: Correggere dati inesatti\n• Cancellazione: Richiedere l\'eliminazione dei tuoi dati ("diritto all\'oblio")\n• Limitazione: Limitare il trattamento dei tuoi dati\n• Portabilità: Ricevere i tuoi dati in formato strutturato\n• Opposizione: Opporti al trattamento dei tuoi dati\n• Reclamo: Presentare un reclamo all\'autorità di protezione dei dati\n\nPer esercitare questi diritti, contattaci a: support@secondchancemarket.store' },
  { title: '7. Conservazione dei Dati', body: 'Conserviamo i tuoi dati per il tempo necessario a:\n\n• Fornire il servizio\n• Conformarci agli obblighi legali (es: 10 anni per dati fiscali)\n• Risolvere controversie\n\nDopo la cancellazione dell\'account, i dati vengono eliminati entro 30 giorni, salvo obblighi legali.' },
  { title: '8. Sicurezza dei Dati', body: 'Implementiamo misure di sicurezza avanzate:\n\n• Crittografia SSL/TLS per tutte le comunicazioni\n• Password crittografate con algoritmi sicuri\n• Accesso limitato ai dati (principio del minimo privilegio)\n• Backup regolari e disaster recovery\n• Monitoraggio continuo per rilevare violazioni\n\nNota: Nessun sistema è 100% sicuro. Se sospetti una violazione, contattaci a support@secondchancemarket.store' },
  { title: '9. Geolocalizzazione', body: 'Utilizziamo la geolocalizzazione per:\n\n• Mostrarti annunci nella tua zona\n• Permetterti di selezionare la tua zona di appartenenza\n\nPuoi disabilitare la geolocalizzazione nelle impostazioni del dispositivo. Questo non influenzerà la tua capacità di usare l\'app, ma dovrai selezionare manualmente la tua zona.' },
  { title: '10. Dati dei Minori', body: 'Second Chance Market è destinato a utenti di 18 anni o più. Non raccogliamo consapevolmente dati da minori. Se scopriamo che un minore ha fornito dati personali, elimineremo immediatamente tali dati.' },
  { title: '11. Modifiche alla Privacy Policy', body: 'Possiamo aggiornare questa Privacy Policy in qualsiasi momento. Ti notificheremo di modifiche significative. Continuando a usare Second Chance Market, accetti la Privacy Policy aggiornata.' },
  { title: '12. Contatti e Reclami', body: 'Per domande sulla privacy: support@secondchancemarket.store\nPer informazioni generali: info@secondchancemarket.store\n\nPer reclami: Puoi presentare un reclamo all\'autorità di protezione dei dati del tuo paese.\n\nAutorità di Protezione dei Dati (Italia): Garante per la Protezione dei Dati Personali (www.garanteprivacy.it)' },
];

export default function PrivacyScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity testID="privacy-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <Shield size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
        <Text style={styles.headerTitle}>Privacy Policy</Text>
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.lastUpdate}>Ultimo aggiornamento: Dicembre 2026</Text>
        <Text style={styles.intro}>
          Questa Privacy Policy descrive come Second Chance Market raccoglie, utilizza e protegge i tuoi dati personali in conformità al Regolamento Generale sulla Protezione dei Dati (GDPR) e alle leggi sulla privacy applicabili.
        </Text>
        {SECTIONS.map((section, i) => (
          <View key={i} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionBody}>{section.body}</Text>
          </View>
        ))}
        <Text style={styles.footer}>© 2026 Second Chance Market. Tutti i diritti riservati.{'\n'}Conforme al GDPR (Regolamento UE 2016/679).</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg.primary },
  header: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border.light,
  },
  backBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  headerTitle: { fontSize: 18, fontFamily: FONTS.bodyBold, color: COLORS.text.primary },
  scroll: { padding: SPACING.lg, paddingBottom: SPACING.xxl },
  lastUpdate: { fontSize: 12, fontFamily: FONTS.body, color: COLORS.text.muted, marginBottom: SPACING.md },
  intro: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.secondary, lineHeight: 20, marginBottom: SPACING.lg },
  section: { marginBottom: SPACING.lg },
  sectionTitle: { fontSize: 16, fontFamily: FONTS.bodyBold, color: COLORS.brand.primaryDark, marginBottom: SPACING.sm },
  sectionBody: { fontSize: 14, fontFamily: FONTS.body, color: COLORS.text.primary, lineHeight: 22 },
  footer: { fontSize: 12, fontFamily: FONTS.body, color: COLORS.text.muted, textAlign: 'center', marginTop: SPACING.lg },
});
