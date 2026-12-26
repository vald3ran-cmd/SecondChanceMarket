import React from 'react';
import { Tabs } from 'expo-router';
import { View, StyleSheet, Platform } from 'react-native';
import { Home, Search, PlusCircle, MessageCircle, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SHADOW } from '../../src/theme';
import { needsAction, useActivity } from '../../src/activity';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const { offers, unreadChats } = useActivity();
  const news = unreadChats + offers.filter(needsAction).length;
  const bottomPadding = Math.max(insets.bottom, 16);
  
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          ...styles.tabBar,
          height: 60 + bottomPadding,
          paddingBottom: bottomPadding,
        },
        tabBarActiveTintColor: COLORS.brand.primary,
        tabBarInactiveTintColor: COLORS.text.muted,
        tabBarLabelStyle: styles.tabLabel,
        tabBarItemStyle: styles.tabItem,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} strokeWidth={1.5} />,
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Cerca',
          tabBarIcon: ({ color, size }) => <Search size={size} color={color} strokeWidth={1.5} />,
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: 'Vendi',
          tabBarIcon: ({ color }) => (
            <View style={styles.createBtn}>
              <PlusCircle size={28} color={COLORS.text.inverse} strokeWidth={1.5} />
            </View>
          ),
          tabBarLabel: () => null,
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chat',
          tabBarBadge: news > 0 ? news : undefined,
          tabBarBadgeStyle: { backgroundColor: COLORS.brand.secondary, color: COLORS.text.inverse },
          tabBarIcon: ({ color, size }) => <MessageCircle size={size} color={color} strokeWidth={1.5} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profilo',
          tabBarIcon: ({ color, size }) => <User size={size} color={color} strokeWidth={1.5} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: COLORS.bg.primary,
    borderTopWidth: 1,
    borderTopColor: COLORS.border.light,
    paddingTop: 8,
    ...SHADOW.soft,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  tabItem: {
    paddingTop: 4,
  },
  createBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.brand.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: -16,
    ...SHADOW.floating,
  },
});