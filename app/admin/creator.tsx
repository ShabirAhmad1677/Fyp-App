import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  ScrollView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { ViroARSceneNavigator, ViroTrackingStateConstants } from '@reactvision/react-viro';
import { supabase } from '@/lib/supabase';
import Colors from '@/constants/colors';
import AdminARScene from '@/components/AR/AdminARScene';
import * as Haptics from 'expo-haptics';

export default function AdminCreatorScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [billboards, setBillboards] = useState<any[]>([]);
  const [selectedBillboard, setSelectedBillboard] = useState<any>(null);
  const [isHosting, setIsHosting] = useState(false);
  const [hasPermissions, setHasPermissions] = useState(false);
  const [scanStatus, setScanStatus] = useState<'idle' | 'scanning' | 'hosting' | 'success'>('idle');
  const [trackingState, setTrackingState] = useState<any>(ViroTrackingStateConstants.TRACKING_UNAVAILABLE);
  const [physicalWidth, setPhysicalWidth] = useState(1.0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const setup = async () => {
      try {
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          Alert.alert("Authentication Required", "Please log in as an admin to map billboards.");
          router.replace('/(auth)/login');
          return;
        }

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
          id,
          business_name,
          business_logo_url,
          media_url,
          glb_asset_url
        )
      `)
      .eq('campaigns.is_active', true)
      .order('created_at', { ascending: false });

    if (data) setBillboards(data);
    if (error) console.error("Error fetching billboards:", error.message);
  };

  const onTrackingUpdated = (state: any) => {
    const prevState = trackingState;
    setTrackingState(state);
    
    // Haptic feedback when tracking becomes strong
    if (state === ViroTrackingStateConstants.TRACKING_NORMAL && prevState !== ViroTrackingStateConstants.TRACKING_NORMAL) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
  };

  const onAnchorHosted = async (anchorId: string) => {
    if (!selectedBillboard) return;

    setScanStatus('success');
    setIsHosting(false);

    try {
      setLoading(true);
      const { error } = await supabase
        .from('billboards')
        .update({ 
          cloud_anchor_id: anchorId,
          physical_width: physicalWidth,
          updated_at: new Array() // Trigger updated_at
        })
        .eq('id', selectedBillboard.id);

      if (error) throw error;

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        "Billboard Live! 🚀",
        `${selectedBillboard.campaigns?.[0]?.business_name || 'Billboard'} is now ready for customers in Mardan.`,
        [{ text: "Great!", onPress: () => router.back() }]
      );
    } catch (err: any) {
      console.error('Database Update Failed:', err.message);
      Alert.alert("Error saving anchor", err.message);
      setScanStatus('idle');
    } finally {
      setLoading(false);
    }
  };

  const startHosting = () => {
    if (!selectedBillboard || trackingState !== ViroTrackingStateConstants.TRACKING_NORMAL) {
      Alert.alert("Low Quality", "Please move your phone around more to improve spatial quality before hosting.");
      return;
    }
    setScanStatus('hosting');
    setIsHosting(true);
  };

  const isFocused = useIsFocused();

  if (!hasPermissions || error) {
    return (
      <View style={styles.loadingContainer}>
        <Ionicons name="alert-circle" size={80} color={Colors.error} />
        <Text style={[styles.statusText, { marginTop: 20 }]}>{error || "Permission Denied"}</Text>
        <TouchableOpacity style={styles.backBtnLarge} onPress={() => router.back()}>
          <Text style={styles.backBtnLargeText}>GO BACK</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isFocused && (
        <ViroARSceneNavigator
          initialScene={{ scene: AdminARScene as any }}
          viroAppProps={{
            isHosting,
            onAnchorHosted,
            setScanStatus,
            onTrackingUpdated,
            glbUrl: selectedBillboard?.campaigns?.[0]?.glb_asset_url || selectedBillboard?.glb_asset_url,
            physicalWidth: physicalWidth
          }}
          style={styles.arView}
        />
      )}

      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={Colors.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>AR Anchor Creator</Text>
        </View>

        {!isHosting && (
          <View style={styles.billboardPicker}>
            <Text style={styles.pickerLabel}>SELECT TARGET:</Text>
            <ScrollView style={styles.pickerList} horizontal showsHorizontalScrollIndicator={false}>
              {billboards.map(bb => {
                const campaign = bb.campaigns?.[0] || bb.campaigns;
                const displayImage = campaign?.business_logo_url || campaign?.media_url;

                return (
                  <TouchableOpacity
                    key={bb.id}
                    style={[styles.bbItem, selectedBillboard?.id === bb.id && styles.bbItemSelected]}
                    onPress={() => {
                      setSelectedBillboard(bb);
                      setPhysicalWidth(bb.physical_width || 1.0);
                    }}
                  >
                    <View style={styles.imageWrapper}>
                      {displayImage ? (
                        <Image source={{ uri: displayImage }} style={styles.bbImage} resizeMode="cover" />
                      ) : (
                        <Ionicons name="image-outline" size={24} color="#666" />
                      )}
                      {selectedBillboard?.id === bb.id && (
                        <View style={styles.checkBadge}>
                          <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
                        </View>
                      )}
                    </View>
                    <Text numberOfLines={1} style={[styles.bbName, selectedBillboard?.id === bb.id && styles.bbNameSelected]}>
                      {campaign?.business_name || 'Unnamed'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* --- SENIOR CTO: MARDAN-PROOF CALIBRATION TOOLS --- */}
        {selectedBillboard && (
          <View style={styles.mappingTools}>
            <View style={styles.qualityHud}>
              <View style={[styles.qualityDot, { 
                backgroundColor: trackingState === ViroTrackingStateConstants.TRACKING_NORMAL ? '#00C851' : '#ff4444' 
              }]} />
              <Text style={styles.qualityText}>
                {trackingState === ViroTrackingStateConstants.TRACKING_NORMAL ? 'SPATIAL QUALITY: STRONG' : 'QUALITY: WEAK - MOVE PHONE'}
              </Text>
            </View>

            <View style={styles.calibrationBox}>
              <View style={styles.sliderHeader}>
                <Ionicons name="resize" size={16} color={Colors.white} />
                <Text style={styles.sliderLabel}>SCALE CALIBRATION: {physicalWidth.toFixed(2)}m</Text>
              </View>
              <View style={styles.adjustmentRow}>
                <TouchableOpacity 
                  style={styles.adjustBtn} 
                  onPress={() => setPhysicalWidth(Math.max(0.1, physicalWidth - 0.05))}
                >
                  <Ionicons name="remove" size={24} color={Colors.white} />
                </TouchableOpacity>
                <View style={styles.widthBarContainer}>
                   <View style={[styles.widthBarFill, { width: `${(physicalWidth / 3) * 100}%` }]} />
                </View>
                <TouchableOpacity 
                  style={styles.adjustBtn} 
                  onPress={() => setPhysicalWidth(Math.min(5.0, physicalWidth + 0.05))}
                >
                  <Ionicons name="add" size={24} color={Colors.white} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        <View style={styles.bottomBar}>
          {scanStatus === 'hosting' ? (
            <View style={styles.statusBox}>
              <ActivityIndicator color={Colors.white} />
              <Text style={styles.statusText}>ENCRYPTING SPATIAL DATA...</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.hostBtn, 
                (!selectedBillboard || trackingState !== ViroTrackingStateConstants.TRACKING_NORMAL) && styles.hostBtnDisabled
              ]}
              onPress={startHosting}
              disabled={!selectedBillboard || loading || trackingState !== ViroTrackingStateConstants.TRACKING_NORMAL}
            >
              <Ionicons name="cloud-upload" size={24} color={Colors.white} />
              <Text style={styles.hostBtnText}>
                {trackingState === ViroTrackingStateConstants.TRACKING_NORMAL ? 'HOST CLOUD ANCHOR' : 'IMPROVE QUALITY TO HOST'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  arView: { flex: 1 },
  loadingContainer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  overlay: { ...StyleSheet.absoluteFillObject, justifyContent: 'space-between', padding: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  backBtnLarge: { marginTop: 30, backgroundColor: Colors.white, paddingVertical: 12, paddingHorizontal: 30, borderRadius: 25 },
  backBtnLargeText: { color: Colors.black, fontWeight: '800' },
  headerTitle: { color: Colors.white, fontSize: 20, fontWeight: '800' },
  billboardPicker: { backgroundColor: 'rgba(0,0,0,0.85)', padding: 16, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  pickerLabel: { color: '#6366F1', fontSize: 10, fontWeight: '900', letterSpacing: 2, marginBottom: 12 },
  pickerList: { flexDirection: 'row' },
  bbItem: { width: 90, alignItems: 'center', marginRight: 12, padding: 8, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)' },
  bbItemSelected: { backgroundColor: 'rgba(99, 102, 241, 0.2)', borderColor: '#6366F1', borderWidth: 1 },
  imageWrapper: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#1A1A1A', justifyContent: 'center', alignItems: 'center', marginBottom: 6, overflow: 'hidden' },
  bbImage: { width: '100%', height: '100%' },
  checkBadge: { position: 'absolute', bottom: -2, right: -2, backgroundColor: 'white', borderRadius: 10 },
  bbName: { color: '#888', fontSize: 10, fontWeight: '700', textAlign: 'center' },
  bbNameSelected: { color: 'white' },
  mappingTools: { backgroundColor: 'rgba(0,0,0,0.85)', padding: 20, borderRadius: 24, gap: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  qualityHud: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center', paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)' },
  qualityDot: { width: 8, height: 8, borderRadius: 4 },
  qualityText: { color: Colors.white, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  calibrationBox: { gap: 12 },
  sliderHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sliderLabel: { color: '#A0A0A0', fontSize: 11, fontWeight: '800' },
  adjustmentRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  adjustBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  widthBarContainer: { flex: 1, height: 8, backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 4, overflow: 'hidden' },
  widthBarFill: { height: '100%', backgroundColor: '#6366F1' },
  bottomBar: { paddingBottom: 10 },
  hostBtn: { backgroundColor: '#00C851', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 18, borderRadius: 24 },
  hostBtnDisabled: { backgroundColor: '#333' },
  hostBtnText: { color: Colors.white, fontSize: 15, fontWeight: '900', letterSpacing: 1 },
  statusBox: { backgroundColor: 'rgba(0,0,0,0.9)', padding: 20, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  statusText: { color: Colors.white, fontWeight: '800', fontSize: 14 }
});
