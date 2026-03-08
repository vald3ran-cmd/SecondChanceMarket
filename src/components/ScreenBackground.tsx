import React from 'react';
import { View, Image, StyleSheet, Dimensions } from 'react-native';

const { width, height } = Dimensions.get('window');

export function ScreenBackground() {
  return (
    <View style={styles.container} pointerEvents="none">
      <Image
        source={require('../../assets/watercolor-bg.png')}
        style={styles.image}
        resizeMode="cover"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: -2,
  },
  image: {
    width: width,
    height: height,
    opacity: 0.4,
  },
});
