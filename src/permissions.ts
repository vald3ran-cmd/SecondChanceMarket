import { Alert, AppState, Linking } from 'react-native';

type Options = {
  /** Called once, when the user comes back to the app after opening the settings. */
  onReturn?: () => void;
  openLabel?: string;
  cancelLabel?: string;
};

/** Alert for a denied permission, with a button that opens the app's page in the phone settings. */
export function showPermissionAlert(title: string, message: string, options: Options = {}) {
  const { onReturn, openLabel = 'Apri impostazioni', cancelLabel = 'Non ora' } = options;
  Alert.alert(title, message, [
    { text: cancelLabel, style: 'cancel' },
    { text: openLabel, onPress: () => openSettings(onReturn) },
  ]);
}

async function openSettings(onReturn?: () => void) {
  let left = false;
  const subscription = onReturn
    ? AppState.addEventListener('change', (state) => {
        if (state === 'background') left = true;
        if (state === 'active' && left) {
          subscription?.remove();
          onReturn();
        }
      })
    : null;
  try {
    await Linking.openSettings();
  } catch (e) {
    subscription?.remove();
    console.log('Cannot open settings:', e);
  }
}
