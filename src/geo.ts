import * as Location from 'expo-location';

/**
 * Coordinates of a city typed by hand (no GPS). Distance search needs real coordinates:
 * without them the backend would place the user in Rome (or at 0,0).
 */
export async function coordsForCity(citta: string, paese: string): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const results = await Location.geocodeAsync(`${citta}, ${paese}`);
    if (results.length > 0) {
      return { latitude: results[0].latitude, longitude: results[0].longitude };
    }
  } catch (e) {
    console.log('Geocoding failed:', e);
  }
  return null;
}
