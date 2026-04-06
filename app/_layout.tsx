import React, { useEffect, useState, createContext, useContext } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session } from '@supabase/supabase-js';
import * as Notifications from 'expo-notifications';
import { supabase } from '@/lib/supabase';
import { useGeoNotifications } from '@/hooks/useGeoNotifications';
import '@/lib/geofencing'; // Ensure the background task is defined globally
import MapboxGL from '@rnmapbox/maps';

// Initialize Mapbox globally
MapboxGL.setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '');

// Configure notifications
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});
import Colors from '@/constants/colors';

// Prevent splash screen from hiding automatically
SplashScreen.preventAutoHideAsync();

// Simple Auth Context
const AuthContext = createContext<{
  session: Session | null;
  isLoading: boolean;
}>({
  session: null,
  isLoading: true,
});

export function useAuth() {
  return useContext(AuthContext);
}

function RootNavigator() {
  const { session, isLoading: isAuthLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  const [hasSeenOnboarding, setHasSeenOnboarding] = useState<boolean | null>(null);
  const [hasPermissionSeen, setHasPermissionSeen] = useState<boolean | null>(null);
  const [hasSelectedInterests, setHasSelectedInterests] = useState<boolean | null>(null);

  const [fontsLoaded] = useFonts({
    // Standard system fonts used, but hook kept for future-proofing
  });

  // Check Onboarding and Interests status
  // Inside RootNavigator in _layout.tsx
  useEffect(() => {
    async function checkStatus() {
      try {
        const onboarding = await AsyncStorage.getItem('hasSeenOnboarding');
        const permission = await AsyncStorage.getItem('hasPermissionSeen');
        const interests = await AsyncStorage.getItem('hasSelectedInterests');

        // Use functional updates to ensure we don't trigger unnecessary loops
        setHasSeenOnboarding(onboarding === 'true');
        setHasPermissionSeen(permission === 'true');
        setHasSelectedInterests(interests === 'true');
      } catch (e) {
        setHasSeenOnboarding(false);
        setHasPermissionSeen(false);
        setHasSelectedInterests(false);
      }
    }
    checkStatus();
  }, [segments, session]); // Keep segments here to force re-check on navigation

  useEffect(() => {
    // Handle notification clicks
    const subscription = Notifications.addNotificationResponseReceivedListener(response => {
      const billboardId = response.notification.request.content.data.billboardId;
      if (billboardId) {
        router.push(`/billboard/${billboardId}`);
      }
    });

    return () => subscription.remove();
  }, [router]);

  // Auth Guard and Redirection Logic
  useEffect(() => {
    const isReady = !isAuthLoading && hasSeenOnboarding !== null && hasPermissionSeen !== null && hasSelectedInterests !== null;

    if (isReady) {
      SplashScreen.hideAsync();
    } else {
      return;
    }

    const inAuthGroup = segments[0] === '(auth)';
    const inOnboarding = segments[0] === 'onboarding';
    const inLocation = segments[0] === 'location-access';
    const inInterests = segments[0] === 'interests';

    console.log('DEBUG: Navigation Guard Status:', {
      session: !!session,
      hasSeenOnboarding,
      hasPermissionSeen,
      hasSelectedInterests,
      currentSegment: segments[0],
      inInterests
    });

    if (!hasSeenOnboarding) {
      if (!inOnboarding) {
        router.replace('/onboarding');
      }
    } else if (!hasPermissionSeen) {
      if (!inLocation) {
        router.replace('/location-access');
      }
    } else if (!session) {
      if (!inAuthGroup) {
        router.replace('/(auth)/login');
      }
    } else if (!hasSelectedInterests) {
      if (!inInterests) {
        router.replace('/interests');
      }
    } else if (inAuthGroup || inOnboarding || inLocation || inInterests) {
      // Redirect to main app if all checks pass and we are in setup screens
      router.replace('/(tabs)');
    }
  }, [session, isAuthLoading, hasSeenOnboarding, hasPermissionSeen, hasSelectedInterests, segments]);

  if (isAuthLoading || hasSeenOnboarding === null || hasPermissionSeen === null || hasSelectedInterests === null) {
    return null;
  }

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="location-access" />
        <Stack.Screen name="interests" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="ar-scanner" />
        <Stack.Screen name="qr-scan" />
        {/* billboard/[id] is automatically discovered from the filesystem */}
      </Stack>
      <StatusBar style="light" />
    </>
  );
}

export default function RootLayout() {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const { setupGeofencing } = useGeoNotifications();

  useEffect(() => {
    // Check session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) {
        setupGeofencing();
      }
      setIsLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) {
        setupGeofencing();
      }
      setIsLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthContext.Provider value={{ session, isLoading }}>
        <RootNavigator />
      </AuthContext.Provider>
    </GestureHandlerRootView>
  );
}
