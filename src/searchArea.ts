import { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import * as Location from 'expo-location';
import { useAuth } from './auth';
import { showPermissionAlert } from './permissions';

export type SearchScope = 'near' | 'italy';
type Coords = { latitude: number; longitude: number };

export const NEAR_RADIUS_KM = 100;

// Position read from the phone: kept until the app is closed, shared by Home and Search.
let phoneCoords: Coords | null = null;

function savedCoords(user: { latitude?: number; longitude?: number } | null): Coords | null {
  if (!user?.latitude || !user?.longitude) return null;
  // Old accounts without a position were placed in the centre of Rome: treat them as unknown.
  if (user.latitude === 41.9028 && user.longitude === 12.4964) return null;
  return { latitude: user.latitude, longitude: user.longitude };
}

/** "Più vicini" or "Tutta Italia", with the parameters to pass to api.getListings. */
export function useSearchArea() {
  const { user } = useAuth();
  const [gps, setGps] = useState<Coords | null>(phoneCoords);
  const [choice, setChoice] = useState<SearchScope | null>(null);
  const [locating, setLocating] = useState(false);

  const saved = savedCoords(user);
  const latitude = saved?.latitude ?? gps?.latitude;
  const longitude = saved?.longitude ?? gps?.longitude;
  const located = latitude != null && longitude != null;
  const scope: SearchScope = located ? choice ?? 'near' : 'italy';

  const locate = useCallback(async (ask: boolean) => {
    setLocating(true);
    try {
      const { status } = ask
        ? await Location.requestForegroundPermissionsAsync()
        : await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') {
        if (ask) {
          showPermissionAlert('Dove ti trovi?',
            'Per mostrarti gli annunci più vicini serve la tua posizione. Puoi attivarla nelle impostazioni del telefono.',
            { onReturn: () => locate(false) });
        }
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      phoneCoords = { latitude: coords.latitude, longitude: coords.longitude };
      setGps(phoneCoords);
      setChoice('near');
    } catch {
      Alert.alert('Posizione non trovata', 'Riprova tra poco, oppure cerca in tutta Italia.');
    } finally {
      setLocating(false);
    }
  }, []);

  const setScope = useCallback((next: SearchScope) => {
    if (next === 'near' && !located) locate(true);
    else setChoice(next);
  }, [located, locate]);

  const areaParams = useCallback((): Record<string, any> => (
    scope === 'near' ? { latitude, longitude, radius_km: NEAR_RADIUS_KM, sort: 'nearest' } : {}
  ), [scope, latitude, longitude]);

  return { scope, setScope, areaParams, locating };
}
