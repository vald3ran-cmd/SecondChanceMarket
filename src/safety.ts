import { Alert } from 'react-native';
import type { Router } from 'expo-router';
import { api } from './api';

type Target = {
  userId: string;
  name: string;
  report: { type: 'user' | 'listing'; id: string };
  blocked?: boolean;
  onChange: (blocked: boolean) => void;
};

async function setBlocked({ userId, name, onChange }: Target, blocked: boolean) {
  try {
    if (blocked) await api.blockUser(userId);
    else await api.unblockUser(userId);
    onChange(blocked);
    if (blocked) {
      Alert.alert(`Hai bloccato ${name}`,
        'Non potete più scrivervi né fare offerte. Puoi sbloccare questa persona da Profilo, Utenti bloccati.');
    }
  } catch (e: any) {
    Alert.alert('Errore', e.message || 'Operazione non riuscita');
  }
}

/** Menu with "report" and "block", shown on listings and chats. */
export function showSafetyMenu(router: Router, target: Target) {
  const { name, report, blocked } = target;
  Alert.alert(name, undefined, [
    {
      text: report.type === 'listing' ? 'Segnala annuncio' : 'Segnala utente',
      onPress: () => router.push(`/report?type=${report.type}&id=${report.id}`),
    },
    blocked
      ? { text: 'Sblocca', onPress: () => setBlocked(target, false) }
      : {
        text: 'Blocca utente', style: 'destructive',
        onPress: () => Alert.alert(`Bloccare ${name}?`,
          'Non vedrai più i suoi annunci e non potrete scrivervi né farvi offerte. Le vendite già pagate si possono concludere.',
          [{ text: 'Annulla', style: 'cancel' },
           { text: 'Blocca', style: 'destructive', onPress: () => setBlocked(target, true) }]),
      },
    { text: 'Annulla', style: 'cancel' },
  ]);
}
