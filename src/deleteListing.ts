import { Alert } from 'react-native';
import { api } from './api';

/** Asks for confirmation, then deletes one of the user's own listings. */
export function confirmDeleteListing(listing: { id: string; title: string }, onDeleted: () => void) {
  Alert.alert(
    'Eliminare l’annuncio?',
    `"${listing.title}" sparisce dall’app con le sue foto e le offerte aperte si chiudono. Non si può annullare.`,
    [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina', style: 'destructive', onPress: async () => {
          try {
            await api.deleteListing(listing.id);
            onDeleted();
          } catch (e: any) {
            Alert.alert('Annuncio non eliminato', e.message || 'Riprova tra poco');
          }
        },
      },
    ],
  );
}
