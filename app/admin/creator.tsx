import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  Platform
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { ViroARSceneNavigator } from '@reactvision/react-viro';
// @ts-ignore - Internal ReactVision API
import { requestRequiredPermissions } from '@reactvision/react-viro';
import { supabase } from '@/lib/supabase';
import Colors from '@/constants/colors';
import AdminARScene from '@/components/AR/AdminARScene';

export default function AdminCreatorScreen() {
  const router = useRouter();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [loading, setLoading] = useState(false);
  const [billboards, setBillboards] = useState<any[]>([]);
  const [selectedBillboard, setSelectedBillboard] = useState<any>(null);
  const [isHosting, setIsHosting] = useState(false);
  const [hasPermissions, setHasPermissions] = useState(false);
  const [scanStatus, setScanStatus] = useState<'idle' | 'scanning' | 'hosting' | 'success'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const setup = async () => {
      try {
        setLoading(true);
        // 1. Critical Security Layer: Auth Check
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          Alert.alert("Authentication Required", "Please log in as an admin to map billboards.");
          router.replace('/(auth)/login');
          return;
        }

        if (Platform.OS === 'web') {
          setHasPermissions(true);
          fetchBillboards();
          return;
        }

        if (!cameraPermission?.granted) {
          const { status } = await requestCameraPermission();
          if (status !== 'granted') {
            setError("Camera access is required to host Cloud Anchors.");
            return;
          }
        }
        // 3. Expo Location Permission
        const { status: locStatus } = await Location.requestForegroundPermissionsAsync();
        if (locStatus !== 'granted') {
          setError("Location access is required for billboard mapping.");
          return;
        }

        setHasPermissions(true);
        fetchBillboards();
      } catch (err: any) {
        console.error('Admin Setup Error:', err);
        setError(err.message || 'Failed to initialize system permissions');
      } finally {
        setLoading(false);
      }
    };
    setup();
  }, []);

  const fetchBillboards = async () => {
    const { data, error } = await supabase
      .from('billboards')
      .select(`
      *,
      campaigns!inner (
        business_name,
        business_logo_url,
        media_url
      )
    `)
      .eq('campaigns.is_active', true) // Only show boards with live ads
      .order('created_at', { ascending: false });

    if (data) setBillboards(data);
    if (error) console.error("Error fetching billboard images:", error.message);
  };

  // 1. Add this inside your AdminCreatorScreen component to track the live bridge
  const onAnchorHosted = async (anchorId: string) => {
    console.log('🚀 [AR_ADMIN] Anchor Successfully Hosted. ID:', anchorId); // Added Log

    if (!selectedBillboard) {
      console.error('❌ [AR_ADMIN] No billboard selected during callback');
      return;
    }

    setScanStatus('success');
    setIsHosting(false);

    try {
      setLoading(true);
      console.log(`📡 [DB] Updating Supabase for Billboard: ${selectedBillboard.name}...`);

      const { data, error } = await supabase
        .from('billboards')
        .update({ cloud_anchor_id: anchorId })
        .eq('id', selectedBillboard.id)
        .select(); // Select to verify the update

      if (error) throw error;

      console.log('✅ [DB] Supabase Update Successful:', data);

      Alert.alert(
        "Success!",
        `Cloud Anchor linked to ${selectedBillboard.name}`,
        [{ text: "OK", onPress: () => router.back() }]
      );
    } catch (err: any) {
      console.error('❌ [ERROR] Database Update Failed:', err.message);
      Alert.alert("Error saving anchor", err.message);
    } finally {
      setLoading(false);
    }
  };



  // 2. Update startHosting with a more robust check
  const startHosting = () => {
    const target = selectedBillboard;

    if (!target || !target.id) return;

    // Use the campaign's business name for the log
    const displayName = target.campaigns?.business_name || target.name || 'Unnamed';

    console.log(`🚀 [AR_ADMIN] Starting Host sequence for: ${displayName} (ID: ${target.id})`);
    setScanStatus('hosting');
    setIsHosting(true);
  };

  const isFocused = useIsFocused();

  if (!hasPermissions || error) {
    return (
      <View style={styles.loadingContainer}>
        <Ionicons name="alert-circle" size={80} color={Colors.error} />
        <Text style={[styles.statusText, { marginTop: 20 }]}>{error || "Permission Denied"}</Text>
        <TouchableOpacity
          style={{ marginTop: 30, backgroundColor: Colors.white, paddingVertical: 12, paddingHorizontal: 30, borderRadius: 25 }}
          onPress={() => router.back()}
        >
          <Text style={{ color: Colors.black, fontWeight: '800' }}>GO BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading && billboards.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.white} />
        <Text style={styles.statusText}>Initializing AR Permissions...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isFocused && (
        <ViroARSceneNavigator
          initialScene={{
            scene: AdminARScene as any,
          }}
          viroAppProps={{
            isHosting,
            onAnchorHosted,
            setScanStatus
          }}
          style={styles.arView}
        />
      )}

      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Billboard Creator</Text>
        </View>

        {!isHosting && (
          <View style={styles.billboardPicker}>
            <Text style={styles.pickerLabel}>SELECT BILLBOARD TO MAP:</Text>
            <ScrollView style={styles.pickerList} horizontal showsHorizontalScrollIndicator={false}>
              {billboards.map(bb => {
                // Access the active campaign data
                const campaign = bb.campaigns?.[0] || bb.campaigns;
                const displayImage = campaign?.business_logo_url || campaign?.media_url;

                return (
                  <TouchableOpacity
                    key={bb.id}
                    style={[styles.bbItem, selectedBillboard?.id === bb.id && styles.bbItemSelected]}
                    onPress={() => setSelectedBillboard(bb)}
                  >
                    <View style={styles.imageWrapper}>
                      {displayImage ? (
                        <Image
                          source={{ uri: displayImage }}
                          style={styles.bbImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <Ionicons name="image-outline" size={24} color="#666" />
                      )}
                      {selectedBillboard?.id === bb.id && (
                        <View style={styles.checkBadge}>
                          <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
                        </View>
                      )}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[styles.bbName, selectedBillboard?.id === bb.id && styles.bbNameSelected]}
                    >
                      {campaign?.business_name || 'Unnamed'}
                    </Text>

                  </TouchableOpacity>

                );
              })}
            </ScrollView>
          </View>
        )}



        <View style={styles.bottomBar}>
          {scanStatus === 'hosting' ? (
            <View style={styles.statusBox}>
              <ActivityIndicator color={Colors.white} />
              <Text style={styles.statusText}>HOSTING CLOUD ANCHOR...</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.hostBtn, !selectedBillboard && styles.hostBtnDisabled]}
              onPress={startHosting}
              disabled={!selectedBillboard || loading}
            >
              <Ionicons name="cloud-upload" size={24} color={Colors.white} />
              <Text style={styles.hostBtnText}>HOST CLOUD ANCHOR</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

// Minimal ScrollView import for the picker
import { ScrollView } from 'react-native-gesture-handler';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  arView: {
    flex: 1,
  },
  bbItem: {
    width: 100, // Fixed width for consistent horizontal scrolling
    alignItems: 'center',
    marginRight: 12,
    padding: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  bbItemSelected: {
    backgroundColor: 'rgba(139, 92, 246, 0.2)',
    borderColor: 'var(--primary)',
    borderWidth: 1,
  },
  imageWrapper: {
    width: 60,
    height: 60,
    borderRadius: 30, // Circle shape
    backgroundColor: '#333',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  bbImage: {
    width: '100%',
    height: '100%',
  },
  checkBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: 'white',
    borderRadius: 10,
  },
  bbName: {
    color: '#A0A0A0',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  bbNameSelected: {
    color: 'white',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: Colors.white,
    fontSize: 20,
    fontWeight: '800',
  },
  billboardPicker: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  pickerLabel: {
    color: '#A0A0A0',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 12,
  },
  pickerList: {
    flexDirection: 'row',
  },
  bottomBar: {
    paddingBottom: 20,
  },
  hostBtn: {
    backgroundColor: '#00C851',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 18,
    borderRadius: 20,
    shadowColor: '#00C851',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  hostBtnDisabled: {
    backgroundColor: '#666',
    shadowOpacity: 0,
  },
  hostBtnText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  statusBox: {
    backgroundColor: 'rgba(0,0,0,0.8)',
    padding: 20,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  statusText: {
    color: Colors.white,
    fontWeight: '700',
  }
});
