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
  { title: '4. Pagamento Protetto e Consegna', body: '• Paga nell\'app: Usa sempre il sistema di pagamento integrato di Second Chance Market. Non effettuare pagamenti esterni: non sono protetti.\n• Pagamento in custodia: L\'acquirente paga il prezzo dell\'articolo più la protezione acquisti (0,50 € + 3% del prezzo) e, se la sceglie, la spedizione. Il totale è mostrato nell\'annuncio prima di pagare. Il denaro resta custodito da Second Chance Market fino alla consegna, tramite Stripe.\n• Ritiro di persona: Accordatevi in chat. Dopo aver consegnato l\'articolo, il venditore tocca "Ho consegnato".\n• Conferma: Quando ha ritirato e controllato l\'articolo, l\'acquirente tocca "Tutto ok" nella chat e il pagamento parte verso il venditore.\n• Sblocco automatico: Se dopo la consegna segnata dal venditore l\'acquirente non conferma né segnala un problema entro 3 giorni, il pagamento si sblocca da solo. Per gli articoli spediti i giorni sono 14 dalla spedizione.\n• Spedizione: Se il venditore la offre, spedisce in Italia con un corriere tracciato e scrive nella chat il codice di tracciamento, di norma entro 5 giorni dal pagamento.\n• Offerte: Il venditore ha 48 ore per rispondere a un\'offerta. Se la accetta, l\'acquirente ha 24 ore per pagare al prezzo concordato.' },
  { title: '5. Protezione dell\'Acquirente', body: '• Se l\'articolo non arriva, non corrisponde alla descrizione o ha difetti non dichiarati, tocca "Segnala un problema" nella chat della vendita.\n• Puoi farlo finché il pagamento è in custodia: prima di confermare ed entro 3 giorni da quando il venditore segna la consegna, o 14 giorni dalla spedizione.\n• La contestazione blocca il pagamento. Lo staff esamina i messaggi e le prove di entrambi, poi decide se rimborsare l\'acquirente o pagare il venditore.\n• Controlla l\'articolo prima di confermare: dopo la conferma il pagamento è sbloccato e non puoi più aprire una contestazione nell\'app.\n\nRestano validi i diritti che la legge ti riconosce.' },
  { title: '6. Vendere: Incassi', body: '• Per pubblicare annunci devi attivare gli incassi con Stripe (Profilo, Incassi e pagamenti).\n• Pubblicare è gratuito e non tratteniamo nulla dal prezzo: la protezione acquisti è a carico di chi compra. Quando il pagamento si sblocca, l\'intero prezzo entra nel tuo saldo.\n• Bonifici: Trasferisci il saldo in banca quando vuoi, da Incassi e pagamenti. Se il saldo è di almeno 35 € il bonifico è gratis: la commissione la paghiamo noi. Se è inferiore a 35 € costa 2 €, trattenuti dal saldo, e te lo mostriamo prima di confermare.\n• Bonifico automatico: Il denaro che resta nel saldo per 60 giorni parte da solo verso il tuo conto, senza commissione. Se elimini l\'account, il saldo ti viene inviato gratis.\n• Segna la consegna o la spedizione solo dopo averla fatta davvero.\n• Se spedisci, imballa bene, usa un corriere tracciato e conserva la ricevuta: se il pacco si perde o si rompe, l\'acquirente può essere rimborsato e il reclamo al corriere spetta a te.\n• Usa l\'indirizzo dell\'acquirente solo per spedire.\n• Se l\'acquirente apre una contestazione, il pagamento resta sospeso finché lo staff non decide. Puoi inviare le tue prove: conserva messaggi, foto e ricevute di consegna.\n• Se l\'acquirente contesta l\'addebito con la propria banca, il pagamento non ancora sbloccato viene sospeso fino all\'esito.' },
  { title: '7. Comunicazione', body: '• Rispondi Prontamente: Rispondi ai messaggi entro 24 ore quando possibile.\n• Usa la Chat: Usa il sistema di chat integrato per tutte le comunicazioni relative alle transazioni.\n• No Spam: Non inviare messaggi ripetitivi o non richiesti.' },
  { title: '8. Valutazioni e Recensioni', body: '• Onestà: Lascia valutazioni oneste basate sulla tua esperienza reale.\n• No Vendette: Non lasciare valutazioni negative per vendetta o per motivi personali.\n• Costruttive: Fornisci feedback costruttivo e utile.' },
  { title: '9. Violazione delle Regole', body: 'La violazione di queste regole può portare a:\n\n• Avvertimento\n• Sospensione temporanea dell\'account\n• Eliminazione permanente dell\'account\n• Segnalazione alle autorità competenti (se necessario)' },
  { title: '10. Segnalazione di Violazioni', body: 'Se noti una violazione di queste regole, segnalalo immediatamente al nostro team di moderazione tramite l\'apposito pulsante nell\'app o scrivendo a support@secondchancemarket.store\n\nPuoi segnalare:\n\n• Articoli proibiti\n• Comportamento inappropriato\n• Frodi o truffe\n• Contenuto offensivo\n\nPer segnalare o bloccare una persona, tocca i tre puntini in alto nell\'annuncio o nella chat. Esaminiamo le segnalazioni entro 24 ore.' },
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
        <Text style={styles.lastUpdate}>Ultimo aggiornamento: Dicembre 2026</Text>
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
