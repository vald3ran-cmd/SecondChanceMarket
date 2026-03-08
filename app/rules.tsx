import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, BookOpen } from 'lucide-react-native';
import { ScreenBackground } from '../src/components/ScreenBackground';
import { COLORS, SPACING, RADIUS, FONTS } from '../src/theme';

const SECTIONS = [
  { title: '1. Comportamento Generale', body: '• Rispetto e Cortesia: Tratta gli altri utenti con rispetto. Non tolleriamo insulti, minacce, molestie o discriminazioni di alcun tipo.\n• Comunicazione Onesta: Comunica in modo chiaro e trasparente. Non ingannare altri utenti.\n• Responsabilità: Sei responsabile di tutte le azioni compiute con il tuo account.' },
  { title: '2. Articoli Proibiti', body: 'Non è consentito vendere o comprare:\n\n• Articoli illegali o contraffatti\n• Armi, munizioni o esplosivi\n• Droghe o sostanze controllate\n• Articoli rubati o di provenienza illegale\n• Materiale sessuale esplicito o pedopornografico\n• Animali vivi (salvo eccezioni legali)\n• Documenti di identità falsi o alterati\n• Articoli che violano diritti d\'autore o marchi registrati\n• Servizi illegali' },
  { title: '3. Descrizione Accurata degli Articoli', body: '• Trasparenza: Descrivi accuratamente le condizioni dell\'articolo (nuovo, usato, danneggiato, etc.)\n• Foto Reali: Usa foto reali dell\'articolo. Non usare immagini da internet o di altri articoli.\n• Difetti: Segnala chiaramente tutti i difetti, danni o problemi.\n• Prezzo Giusto: Fissa un prezzo equo e ragionevole.' },
  { title: '4. Transazioni Sicure', body: '• Pagamento Sicuro: Usa sempre il sistema di pagamento integrato di Second Chance Market.\n• No Pagamenti Esterni: Non effettuare pagamenti al di fuori della piattaforma senza protezione.\n• Consegna: Consegna l\'articolo entro i tempi concordati.\n• Tracciamento: Usa servizi di spedizione tracciabili quando possibile.' },
  { title: '5. Protezione dell\'Acquirente', body: '• Se l\'articolo non corrisponde alla descrizione, puoi richiedere un rimborso.\n• Se l\'articolo non arriva, puoi richiedere un rimborso.\n• Hai 30 giorni per segnalare problemi dopo la ricezione.' },
  { title: '6. Protezione del Venditore', body: '• Se l\'acquirente non paga, puoi annullare la transazione.\n• Se l\'acquirente dichiara falsamente che l\'articolo non è arrivato, puoi fornire la prova di consegna.\n• Conserva tutte le comunicazioni e le prove di transazione.' },
  { title: '7. Comunicazione', body: '• Rispondi Prontamente: Rispondi ai messaggi entro 24 ore quando possibile.\n• Usa la Chat: Usa il sistema di chat integrato per tutte le comunicazioni relative alle transazioni.\n• No Spam: Non inviare messaggi ripetitivi o non richiesti.' },
  { title: '8. Valutazioni e Recensioni', body: '• Onestà: Lascia valutazioni oneste basate sulla tua esperienza reale.\n• No Vendette: Non lasciare valutazioni negative per vendetta o per motivi personali.\n• Costruttive: Fornisci feedback costruttivo e utile.' },
  { title: '9. Violazione delle Regole', body: 'La violazione di queste regole può portare a:\n\n• Avvertimento\n• Sospensione temporanea dell\'account\n• Eliminazione permanente dell\'account\n• Segnalazione alle autorità competenti (se necessario)' },
  { title: '10. Segnalazione di Violazioni', body: 'Se noti una violazione di queste regole, segnalalo immediatamente al nostro team di moderazione tramite l\'apposito pulsante nell\'app o scrivendo a support@secondchancemarket.store\n\nPuoi segnalare:\n\n• Articoli proibiti\n• Comportamento inappropriato\n• Frodi o truffe\n• Contenuto offensivo' },
  { title: '11. Modifiche alle Regole', body: 'Ci riserviamo il diritto di modificare queste regole in qualsiasi momento. Ti notificheremo di eventuali modifiche importanti. Continuando a usare Second Chance Market, accetti le regole aggiornate.' },
  { title: '12. Contatti', body: 'Per supporto: support@secondchancemarket.store\nPer informazioni generali: info@secondchancemarket.store\n\nSito web: www.secondchancemarket.store' },
];

export default function RulesScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScreenBackground />
      <View style={styles.header}>
        <TouchableOpacity testID="rules-back-btn" onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color={COLORS.text.primary} strokeWidth={1.5} />
        </TouchableOpacity>
        <BookOpen size={20} color={COLORS.brand.primary} strokeWidth={1.5} />
        <Text style={styles.headerTitle}>Regole della Community</Text>
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.lastUpdate}>Ultimo aggiornamento: Marzo 2026</Text>
        <Text style={styles.intro}>
          Benvenuto su Second Chance Market! Leggi attentamente queste regole prima di iniziare a vendere o comprare. Accettando queste regole, ti impegni a rispettarle.
        </Text>
        {SECTIONS.map((section, i) => (
          <View key={i} style={styles.section}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionBody}>{section.body}</Text>
          </View>
        ))}
        <Text style={styles.footer}>© 2026 Second Chance Market. Tutti i diritti riservati.</Text>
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
