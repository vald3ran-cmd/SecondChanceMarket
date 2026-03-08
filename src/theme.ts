export const COLORS = {
  bg: { primary: '#FFFFF0', secondary: '#FAF8F1', tertiary: '#F0EFE9', modal: 'rgba(255,255,240,0.95)' },
  brand: { primary: '#8DA399', primaryLight: '#AEC0B6', primaryDark: '#6B8278', secondary: '#E07A5F', secondaryLight: '#F2A691', accent: '#D4A373' },
  text: { primary: '#2D3436', secondary: '#636E72', muted: '#B2BEC3', inverse: '#FFFFF0' },
  status: { success: '#5E8C83', error: '#D9534F', warning: '#F0B429', info: '#7F9CF5' },
  border: { light: 'rgba(141,163,153,0.2)', medium: 'rgba(141,163,153,0.4)' },
};

export const SPACING = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 };
export const RADIUS = { sm: 8, md: 16, lg: 24, full: 9999 };

export const FONTS = {
  heading: 'Pacifico',
  body: 'NunitoSans',
  bodyMedium: 'NunitoSans-Medium',
  bodySemiBold: 'NunitoSans-SemiBold',
  bodyBold: 'NunitoSans-Bold',
  bodyExtraBold: 'NunitoSans-ExtraBold',
};

export const SHADOW = {
  soft: { shadowColor: '#2D3436', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 3 },
  floating: { shadowColor: '#2D3436', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.12, shadowRadius: 24, elevation: 8 },
};

export const CATEGORIES = [
  { name: 'Elettronica', icon: 'Smartphone' },
  { name: 'Abbigliamento', icon: 'Shirt' },
  { name: 'Casa & Arredamento', icon: 'Armchair' },
  { name: 'Sport & Tempo Libero', icon: 'Bike' },
  { name: 'Libri & Media', icon: 'BookOpen' },
  { name: 'Altro', icon: 'Package' },
] as const;

export const CONDITIONS = ['Nuovo', 'Come nuovo', 'Buono', 'Discreto', 'Da riparare'] as const;
