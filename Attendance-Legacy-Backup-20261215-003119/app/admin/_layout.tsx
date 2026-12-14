import { Stack, Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
export default function AdminLayout() {
  const { loading, user, hasPermission } = useAuth();
  const { theme } = useTheme();
  if (loading) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background }}><ActivityIndicator color={theme.accent} /></View>;
  if (!user) return <Redirect href="/login" />;
  if (!(['attendance', 'fees', 'inventory', 'uniforms', 'members'] as const).some(hasPermission)) return <Redirect href="/(tabs)/home" />;
  return <Stack screenOptions={{ headerStyle: { backgroundColor: theme.primary }, headerTintColor: theme.onPrimary, headerTitleStyle: { fontWeight: 'bold' }, contentStyle: { backgroundColor: theme.background } }}>
    <Stack.Screen name="mark-attendance" options={{ title: 'Mark Attendance' }} />
    <Stack.Screen name="attendance-history" options={{ headerShown: false }} />
    <Stack.Screen name="manage-fees" options={{ title: 'Manage Fees' }} />
    <Stack.Screen name="manage-inventory" options={{ title: 'Manage Inventory' }} />
    <Stack.Screen name="manage-uniforms" options={{ title: 'Manage Uniforms' }} />
    <Stack.Screen name="manage-members" options={{ title: 'Manage Members' }} />
    <Stack.Screen name="assign-tags" options={{ title: 'Assign Tags' }} />
  </Stack>;
}
