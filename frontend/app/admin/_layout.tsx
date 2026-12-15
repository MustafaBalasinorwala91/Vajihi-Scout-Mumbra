import { Stack, Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';

export default function AdminLayout() {
  const { loading, user, isAuthenticated, hasPermission } = useAuth();
  const { theme } = useTheme();
  if (loading) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background }}><ActivityIndicator color={theme.accent} /></View>;
  if (!isAuthenticated) return <Redirect href="/login" />;
  const canManageFees = hasPermission('fees');
  const isAdmin = user?.role === 'admin';
  if (!canManageFees && !isAdmin) return <Redirect href="/(tabs)/home" />;
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: theme.primary }, headerTintColor: theme.onPrimary, headerTitleStyle: { fontWeight: 'bold' }, contentStyle: { backgroundColor: theme.background } }}>
      <Stack.Protected guard={canManageFees}>
        <Stack.Screen name="manage-fees" options={{ title: 'Manage Fees' }} />
      </Stack.Protected>
      <Stack.Protected guard={isAdmin}>
        <Stack.Screen name="manage-members" options={{ title: 'Manage Members' }} />
      </Stack.Protected>
    </Stack>
  );
}
