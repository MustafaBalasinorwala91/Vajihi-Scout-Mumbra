import React, { useEffect as useInventoryStatusEffect } from 'react';
import { setStatusBarStyle , StatusBar } from 'expo-status-bar';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import NotificationBell from '../../components/common/NotificationBell';

const categories = [
  { id: 'uniforms', title: 'Uniforms', subtitle: 'View and manage uniform catalog', icon: 'shirt-outline', iconLibrary: 'ionicons', iconBackground: '#EEE7FF', accent: '#6C4DFF', darkBackground: '#30254D', darkAccent: '#B5A8FF', route: '/inventory/uniforms' },
  { id: 'instruments', title: 'Instruments', subtitle: 'View and manage instruments', icon: 'musical-notes-outline', iconLibrary: 'ionicons', iconBackground: '#FFE8F0', accent: '#D9467A', darkBackground: '#422536', darkAccent: '#F9A8C9', route: '/inventory/instruments' },
  { id: 'others', title: 'Others', subtitle: 'View and manage other inventory items', icon: 'cube-outline', iconLibrary: 'material', iconBackground: '#E7F1FF', accent: '#2878D8', darkBackground: '#20354D', darkAccent: '#93C5FD', route: '/inventory/others' },
] as const;

export default function InventoryScreen() {
  const router = useRouter();
  const { theme, darkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  useInventoryStatusEffect(() => { if (focused) setStatusBarStyle('light'); }, [focused, darkMode]);
  const { width } = useWindowDimensions();
  const compact = width < 360;
  const iconSize = compact ? 54 : 70;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {focused && <StatusBar style="light" />}
      <View style={{ height: insets.top, backgroundColor: '#2B145A' }} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <LinearGradient colors={['#2B145A', '#5B3DF5']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.header, { paddingTop: Math.max(24, 80 - insets.top) }]}>
          <View style={styles.headerTop}>
            <View style={styles.headerTextContainer}>
              <Text style={[styles.headerTitle, compact && { fontSize: 32 }]}>Inventory</Text>
              <Text style={styles.headerSubtitle}>Organisational items & assignments</Text>
            </View>
            <NotificationBell />
          </View>
        </LinearGradient>
        <View style={[styles.categoriesSection, compact && { paddingHorizontal: 14 }]}>
          <Text style={[styles.sectionTitle, { color: theme.title }]}>Categories</Text>
          <Text style={[styles.sectionSubtitle, { color: theme.subtitle }]}>Choose a category to manage its catalogue, stock and assignments.</Text>
          {categories.map(category => {
            const accent = darkMode ? category.darkAccent : category.accent;
            const iconBackground = darkMode ? category.darkBackground : category.iconBackground;
            return (
              <TouchableOpacity key={category.id} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`Manage ${category.title}`} style={[styles.categoryCard, { backgroundColor: theme.card, borderColor: theme.border }, darkMode && { elevation: 0, shadowOpacity: 0 }, compact && { padding: 12 }]} onPress={() => router.push(category.route)}>
                <View style={styles.categoryTop}>
                  <View style={[styles.categoryIcon, { backgroundColor: iconBackground, width: iconSize, height: iconSize, marginRight: compact ? 10 : 15 }]}>
                    {category.iconLibrary === 'material' ? <MaterialCommunityIcons name={category.icon} size={compact ? 28 : 34} color={accent} /> : <Ionicons name={category.icon} size={compact ? 28 : 34} color={accent} />}
                  </View>
                  <View style={styles.categoryInfo}>
                    <Text style={[styles.categoryTitle, { color: theme.title }, compact && { fontSize: 19 }]}>{category.title}</Text>
                    <Text style={[styles.categorySubtitle, { color: theme.subtitle }]}>{category.subtitle}</Text>
                  </View>
                  <View style={[styles.arrowContainer, { backgroundColor: iconBackground }]}><Ionicons name="chevron-forward" size={22} color={accent} /></View>
                </View>
                <View style={[styles.categoryFooter, { borderTopColor: darkMode ? theme.divider : `${accent}18` }]}>
                  <Text style={[styles.categoryFooterText, { color: accent }]}>Manage {category.title}</Text>
                  <Ionicons name="arrow-forward" size={17} color={accent} />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 24 },
  header: { paddingHorizontal: 24, paddingBottom: 100, borderBottomLeftRadius: 43, borderBottomRightRadius: 42, overflow: 'hidden' },
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  headerTextContainer: { flex: 1, minWidth: 0, paddingRight: 14 },
  headerTitle: { color: '#fff', fontSize: 38, fontWeight: '800', letterSpacing: -0.5 },
  headerSubtitle: { color: '#E9DDFF', fontSize: 16, marginTop: 7, lineHeight: 22 },
  categoriesSection: { marginTop: 28, paddingHorizontal: 20, width: '100%', maxWidth: 760, alignSelf: 'center' },
  sectionTitle: { fontSize: 25, fontWeight: '800' },
  sectionSubtitle: { fontSize: 13.5, lineHeight: 20, marginTop: 5, marginBottom: 16 },
  categoryCard: { borderRadius: 24, padding: 16, marginBottom: 16, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 3 },
  categoryTop: { flexDirection: 'row', alignItems: 'center', minHeight: 82 },
  categoryIcon: { borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
  categoryInfo: { flex: 1, minWidth: 0, paddingRight: 10 },
  categoryTitle: { fontSize: 21, fontWeight: '800' },
  categorySubtitle: { fontSize: 13.5, marginTop: 5, lineHeight: 19 },
  arrowContainer: { width: 40, height: 40, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  categoryFooter: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  categoryFooterText: { fontSize: 13, fontWeight: '800', flexShrink: 1 },
});
