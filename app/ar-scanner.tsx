import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { ViroARSceneNavigator, ViroARTrackingTargets } from '@reactvision/react-viro';
// @ts-ignore - Internal ReactVision APIs
import { requestRequiredPermissions, rvFindNearbyCloudAnchors } from '@reactvision/react-viro';
import { useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import LottieView from 'lottie-react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  FadeInUp,
  withTiming
} from 'react-native-reanimated';
import { supabase } from '@/lib/supabase';
import Colors from '@/constants/colors';
import ARScene from '@/components/AR/ARScene';
import * as Audio from 'expo-audio';
import * as Haptics from 'expo-haptics';
import * as turf from '@turf/turf';
import { useLocation } from '@/hooks/useLocation';
import { useNearbyBillboards } from '@/hooks/useNearbyBillboards';
import { logEvent } from '@/lib/analytics';

// console.log('AR SCANNER FILE LOADED ✅');

export default function ARScanScreen() {
  console.log('AR SCANNER COMPONENT RENDERED ✅');
  const router = useRouter();
  const { location } = useLocation();
  const { billboards } = useNearbyBillboards(
    location?.coords.latitude || 34.1989,
    location?.coords.longitude || 72.0404,
    5 // Small radius for AR focus (5km)
  );

  const [detected, setDetected] = useState(false);
  const [nearestDist, setNearestDist] = useState<number | null>(null);
  const [scanStatus, setScanStatus] = useState<'targeting' | 'authenticating' | 'revealing' | 'idle'>('targeting');
  const [loading, setLoading] = useState(true);
  const [campaignMap, setCampaignMap] = useState<Record<string, any>>({});
  const [error, setError] = useState<string | null>(null);
  const [flashlight, setFlashlight] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [detectedCampaign, setDetectedCampaign] = useState<any>(null);
  const arNavigatorRef = useRef<any>(null);
  const isFocused = useIsFocused();

  const successPlayer = Audio.useAudioPlayer('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');

  useEffect(() => {
    return () => {
      if (arNavigatorRef.current) {
        console.log('Pausing AR Engine for battery savings... 🔋');
        if (typeof arNavigatorRef.current.pauseAR === 'function') {
          arNavigatorRef.current.pauseAR();
        }
      }
    };
  }, []);

  const [hasPermissions, setHasPermissions] = useState(false);
  const dotOpacity = useSharedValue(1);
  const safetyBlur = useSharedValue(0);

  // ── Consolidated Permissions & Discovery ─────────────────────────────────────
  useEffect(() => {
    if (Platform.OS === 'web') {
      setLoading(false);
      setHasPermissions(true);
      return;
    }

    const checkAllPermissions = async () => {
      try {
        setLoading(true);

        // 1. Expo Camera Permission (Hook Based)
        if (!cameraPermission?.granted) {
          const { status } = await requestCameraPermission();
          if (status !== 'granted') {
            setError("Camera access is required for AR scanning.");
            setLoading(false);
            return;
          }
        }

        // 2. Expo Location Permission
        const { status: locStatus } = await Location.requestForegroundPermissionsAsync();
        if (locStatus !== 'granted') {
          setError("Location access is required for spatial billboard discovery.");
          setLoading(false);
          return;
        }

        setHasPermissions(true);
        // Start AR Setup after permissions are confirmed
        await setupARData();
      } catch (err: any) {
        console.error('Permission/Setup Error:', err);
        setError(err.message || 'Failed to initialize system permissions');
      } finally {
        setLoading(false);
      }
    };

    checkAllPermissions();
  }, []);

  // Senior Safety Logic: Hard Redirect if driving (Depends on permissions)
  useEffect(() => {
    if (!hasPermissions) return;

    let subscription: Location.LocationSubscription | null = null;
    const startWatching = async () => {
      subscription = await Location.watchPositionAsync({
        accuracy: Location.Accuracy.High,
        distanceInterval: 10,
      }, (loc) => {
        const speedKph = (loc.coords.speed || 0) * 3.6;
        if (speedKph > 20) {
          Alert.alert(
            "Safety Warning",
            "AR Scanning is disabled while moving at high speeds for your safety.",
            [{ text: "Go to Map", onPress: () => router.replace('/(tabs)') }]
          );
          Speech.speak("Driving detected. Redirecting to Map for your safety.", {
            language: 'en',
            pitch: 1.0,
            rate: 0.9,
          });
          router.replace('/(tabs)');
        }
      });
    };

    startWatching();
    return () => subscription?.remove();
  }, [hasPermissions]);

  const animatedBlurStyle = useAnimatedStyle(() => ({
    opacity: safetyBlur.value,
    display: safetyBlur.value > 0 ? 'flex' : 'none',
  }));

  // Proximity Logic: GPS radar & Cloud Anchor Reveal
  useEffect(() => {
    if (detected || !location || Object.keys(campaignMap).length === 0) return;

    const cloudAnchorIds = Object.values(campaignMap)
      .filter((c: any) => !!c.cloud_anchor_id)
      .map((c: any) => c.cloud_anchor_id);

    const interval = setInterval(() => {
      // Find nearest billboard via GPS
      let minD = Infinity;
      Object.values(campaignMap).forEach((bb: any) => {
        // Safety Check: Ensure coordinates are valid numbers
        const lat = bb.latitude;
        const lng = bb.longitude;

        if (typeof lat !== 'number' || typeof lng !== 'number') return;

        const d = turf.distance(
          turf.point([location.coords.longitude, location.coords.latitude]),
          turf.point([lng, lat]),
          { units: 'meters' }
        );
        if (d < minD) minD = d;
      });

      setNearestDist(minD);

      // Viro 2.54.0 Proximity Scanning
      if (minD < 50 && cloudAnchorIds.length > 0) {
        setScanStatus('authenticating');
        // Tell Viro to scan the camera feed specifically for our nearby Cloud Anchors
        rvFindNearbyCloudAnchors(cloudAnchorIds);
      } else {
        setScanStatus('targeting');
      }

      if (minD < 100) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    }, nearestDist && nearestDist < 20 ? 400 : 1500);

    return () => clearInterval(interval);
  }, [location, campaignMap, nearestDist, detected]);

  useEffect(() => {
    dotOpacity.value = withRepeat(
      withTiming(0, { duration: 800 }),
      -1,
      true
    );
  }, []);

  const animatedDotStyle = useAnimatedStyle(() => ({
    opacity: dotOpacity.value,
  }));

  const setupARData = async () => {
    try {
      // Helper to validate absolute URLs
      const isValidUrl = (url?: string) => {
        if (!url) return false;
        return url.startsWith('http://') || url.startsWith('https://');
      };

      // 🔍 NEW: Pre-flight check to ensure image is actually reachable
      const isImageAlive = async (url: string) => {
        try {
          // Use HEAD request to save bandwidth - only checks for HTTP 200
          const res = await fetch(url, { method: 'HEAD' });
          return res.ok;
        } catch (e) {
          return false;
        }
      };

      // Fetch billboards (Cloud Anchors primary, Image Targets fallback)
      const { data, error: supabaseError } = await supabase
        .from('billboards')
        .select('*, campaigns(*)')
        .or('cloud_anchor_id.not.is.null,image_target_url.not.is.null');

      if (supabaseError) throw supabaseError;

      if (data) {
        const targets: Record<string, any> = {};
        const viroImageTargets: Record<string, any> = {};

        // Use for...of to allow for await inside the loop
        for (const bb of data) {
          const activeCampaign = bb.campaigns?.find((c: any) => c.is_active);
          if (activeCampaign) {
            const targetKey = bb.cloud_anchor_id || `target_${bb.id}`;
            const isCloudAnchor = !!bb.cloud_anchor_id;

            // Validate image existence if this is an image target
            let hasValidImage = false;
            if (bb.image_target_url && isValidUrl(bb.image_target_url)) {
              hasValidImage = await isImageAlive(bb.image_target_url);
            }

            if (isCloudAnchor || hasValidImage) {
              targets[targetKey] = {
                ...activeCampaign,
                billboard_id: bb.id,
                cloud_anchor_id: bb.cloud_anchor_id,
                latitude: bb.latitude,
                longitude: bb.longitude,
                glb_asset_url: activeCampaign.glb_asset_url || bb.glb_asset_url || 'https://github.com/KhronosGroup/glTF-Sample-Models/raw/master/2.0/Duck/glTF-Binary/Duck.glb', // Fallback duck
                physical_width: bb.physical_width || 2
              };

              // Setup legacy Image Targets only if URL is confirmed alive
              if (hasValidImage && !isCloudAnchor) {
                console.log(`DEBUG: Registering AR Image Target for: target_${bb.id}`, bb.image_target_url);
                viroImageTargets[`target_${bb.id}`] = {
                  source: { uri: bb.image_target_url },
                  orientation: 'Up',
                  physicalWidth: bb.physical_width || 2,
                };
              }
            } else {
              console.warn(`⚠️ WARNING: Skipping billboard ${bb.id} - Reason: ${bb.image_target_url ? 'Image 404 or invalid' : 'No anchor/target defined'}`);
            }
          }
        }

        if (Object.keys(viroImageTargets).length > 0) {
          try {
            ViroARTrackingTargets.createTargets(viroImageTargets);
            console.log('✅ DEBUG: Successfully registered all valid Image Targets.');
          } catch (e) {
            console.error('❌ DEBUG: Critical error during Image Target registration:', e);
          }
        }
        setCampaignMap(targets);
      }
    } catch (err: any) {
      console.error('Data Fetch Error:', err);
      throw err;
    }
  };

  const handleTargetFound = (billboardId: string) => {
    if (detected) return; // Prevent multiple triggers

    setScanStatus('revealing');
    setDetected(true);

    // Play success sound and haptic feedback
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (successPlayer) successPlayer.play();
    } catch (e) {
      console.warn('Feedback failed', e);
    }

    const campaign = Object.values(campaignMap).find(c => c.billboard_id === billboardId);
    setDetectedCampaign(campaign);
    logEvent('scan', billboardId, campaign?.id || null);

    // CTO Strategy: We no longer auto-redirect. 
    // We let the user interact with the Business Card UI Overlay.
    // setTimeout(() => {
    //   router.push(`/billboard/${billboardId}`);
    // }, 1200);
  };

  const handleCall = () => {
    if (detectedCampaign?.contact) {
      Linking.openURL(`tel:${detectedCampaign.contact}`);
    } else {
      Alert.alert("No contact info", "This business hasn't provided a phone number.");
    }
  };

  const handleWebsite = () => {
    if (detectedCampaign?.website_url) {
      Linking.openURL(detectedCampaign.website_url);
    } else {
      Alert.alert("No website", "This business hasn't provided a website URL.");
    }
  };

  const [saving, setSaving] = useState(false);
  const handleSave = async () => {
    if (!detectedCampaign) return;
    
    try {
      setSaving(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        Alert.alert("Login Required", "Please log in to save offers to your wallet.");
        return;
      }

      const { error: saveError } = await supabase
        .from('saved_offers')
        .insert({
          user_id: user.id,
          campaign_id: detectedCampaign.id,
        });

      if (saveError) {
        if (saveError.code === '23505') {
          Alert.alert("Already Saved", "This offer is already in your wallet! 🎒");
        } else {
          throw saveError;
        }
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert("Success! 🎊", "Offer saved to your wallet. You can redeem it anytime!");
        logEvent('save', detectedCampaign.billboard_id, detectedCampaign.id);
      }
    } catch (err: any) {
      console.error('Save Error:', err.message);
      Alert.alert("Save Failed", "Could not save offer. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // Conditional rendering at the BOTTOM
  if (Platform.OS === 'web') {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>AR Scanning is not supported on Web.</Text>
        <TouchableOpacity style={styles.closeBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={28} color={Colors.white} />
        </TouchableOpacity>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.white} />
        <Text style={styles.loadingText}>Initializing AR Scanner...</Text>
      </View>
    );
  }

  if (!hasPermissions || error) {
    return (
      <View style={styles.errorContainer}>
        <Ionicons name="alert-circle" size={80} color={Colors.error} />
        <Text style={styles.errorTitle}>Permissions Required</Text>
        <Text style={styles.errorText}>
          {error || "To scan billboards, we need access to your camera and spatial location."}
        </Text>
        <TouchableOpacity
          style={styles.retryBtn}
          onPress={() => router.back()}
        >
          <Text style={styles.retryBtnText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Senior Flashlight Fix: Hardware torch control */}
      {flashlight && (
        <CameraView
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
          enableTorch={flashlight}
        />
      )}

      {isFocused && (
        <ViroARSceneNavigator
          initialScene={{
            scene: ARScene as any,
          }}
          ref={arNavigatorRef}
          viroAppProps={{ onTargetFound: handleTargetFound, campaignMap }}
          style={styles.arView}
        />
      )}

      {/* Overlay UI */}
      <SafeAreaView style={styles.overlay} edges={['top']}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.closeBtn} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={28} color={Colors.white} />
          </TouchableOpacity>
          <View style={styles.discoveryHud}>
            {nearestDist !== null && (
              <View style={styles.hudBadge}>
                <Ionicons
                  name={nearestDist < 50 ? "radio" : "navigate-outline"}
                  size={14}
                  color={nearestDist < 50 ? "#00C851" : Colors.white}
                />
                <Text style={styles.hudText}>
                  {nearestDist < 50
                    ? `Billboard detected! ${nearestDist.toFixed(0)}m`
                    : `Searching... (~${(nearestDist / 1000).toFixed(1)}km)`}
                </Text>
              </View>
            )}
          </View>
          {/* Senior Flashlight Toggle */}
          <TouchableOpacity
            style={[styles.iconBtn, flashlight && { backgroundColor: '#00C851' }]}
            onPress={() => setFlashlight(!flashlight)}
          >
            <Ionicons name={flashlight ? "flashlight" : "flashlight-outline"} size={24} color={Colors.white} />
          </TouchableOpacity>
        </View>

        <View style={styles.frameContainer}>
          {/* Lottie radar animation */}
          {!detected && (
            <LottieView
              source={require('@/assets/Scan.json')}
              autoPlay
              loop
              style={[
                styles.radarAnimation,
                nearestDist !== null && nearestDist < 50 && { opacity: 0.8 }
              ]}
            />
          )}

          <View style={styles.frame}>
            <View style={[styles.corner, styles.topLeft, nearestDist !== null && nearestDist < 50 && { borderColor: '#00C851' }]} />
            <View style={[styles.corner, styles.topRight, nearestDist !== null && nearestDist < 50 && { borderColor: '#00C851' }]} />
            <View style={[styles.corner, styles.bottomLeft, nearestDist !== null && nearestDist < 50 && { borderColor: '#00C851' }]} />
            <View style={[styles.corner, styles.bottomRight, nearestDist !== null && nearestDist < 50 && { borderColor: '#00C851' }]} />
          </View>

          {/* Scanning status */}
          <View style={[styles.scanStatus, detected && styles.scanStatusFound, !detected && nearestDist !== null && nearestDist < 50 && styles.scanStatusNear]}>
            {detected ? (
              <>
                <Ionicons name="gift" size={16} color="#00C851" />
                <Text style={styles.scanStatusText}>REVEALING REWARD! ✨</Text>
              </>
            ) : scanStatus === 'authenticating' ? (
              <>
                <ActivityIndicator size="small" color="#00C851" />
                <Text style={styles.scanStatusText}>AUTHENTICATING OFFER...</Text>
              </>
            ) : nearestDist !== null && nearestDist < 50 ? (
              <>
                <Ionicons name="scan" size={16} color="#00C851" />
                <Text style={styles.scanStatusText}>TARGET LOCKED! HOLD STEADY</Text>
              </>
            ) : (
              <>
                <Animated.View style={[styles.scanDot, animatedDotStyle]} />
                <Text style={styles.scanStatusText}>TARGETING BILLBOARDS...</Text>
              </>
            )}
          </View>
        </View>

        {/* Safety Overlay */}
        <Animated.View style={[styles.safetyOverlay, animatedBlurStyle]}>
          <Ionicons name="warning" size={64} color={Colors.white} />
          <Text style={styles.safetyTitle}>Safety First!</Text>
          <Text style={styles.safetyText}>Scanning is disabled while driving. Please pull over safely to interact.</Text>
          <TouchableOpacity style={styles.safetyBtn} onPress={() => router.replace('/(tabs)/map')}>
            <Text style={styles.safetyBtnText}>Switch to Map View</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* Detection Flash */}
        {detected && <View style={styles.detectionFlash} />}

        {/* --- SENIOR CTO: INTERACTIVE BUSINESS CARD OVERLAY --- */}
        {detected && detectedCampaign && (
          <Animated.View
            entering={FadeInUp.duration(600)}
            style={styles.businessCard}
          >
            <View style={styles.cardHeader}>
              <View style={styles.businessIcon}>
                <Ionicons name="business" size={24} color={Colors.white} />
              </View>
              <View>
                <Text style={styles.cardBusinessName}>{detectedCampaign.business_name}</Text>
                <Text style={styles.cardOfferTitle}>{detectedCampaign.title}</Text>
              </View>
            </View>

            <View style={styles.cardActions}>
              <TouchableOpacity style={styles.cardActionBtn} onPress={handleCall}>
                <Ionicons name="call" size={20} color={Colors.white} />
                <Text style={styles.cardBtnText}>Call</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.cardActionBtn, styles.primaryBtn]} onPress={handleWebsite}>
                <Ionicons name="globe" size={20} color={Colors.white} />
                <Text style={styles.cardBtnText}>Website</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.cardActionBtn, { backgroundColor: '#8B5CF6' }]} 
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <>
                    <Ionicons name="wallet-outline" size={20} color={Colors.white} />
                    <Text style={styles.cardBtnText}>Save</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cardActionBtn}
                onPress={() => router.push(`/billboard/${detectedCampaign.billboard_id}`)}
              >
                <Ionicons name="gift" size={20} color={Colors.white} />
                <Text style={styles.cardBtnText}>Details</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.closeCardBtn}
              onPress={() => {
                setDetected(false);
                setDetectedCampaign(null);
              }}
            >
              <Ionicons name="close-circle" size={32} color="rgba(255,255,255,0.4)" />
            </TouchableOpacity>
          </Animated.View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  arView: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  loadingText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: '600',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 24,
    gap: 16,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.white,
    letterSpacing: -0.5,
  },
  frameContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    width: 280,
    height: 280,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderColor: Colors.white,
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
  },
  radarAnimation: {
    position: 'absolute',
    width: 380,
    height: 380,
    opacity: 0.5,
  },
  scanStatus: {
    position: 'absolute',
    bottom: -60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
  },
  scanStatusFound: {
    backgroundColor: 'rgba(0,200,81,0.2)',
    borderWidth: 1,
    borderColor: '#00C851',
  },
  scanStatusNear: {
    backgroundColor: 'rgba(0,200,81,0.1)',
    borderColor: 'rgba(0,200,81,0.5)',
    borderWidth: 1,
  },
  scanDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#00C851',
  },
  scanStatusText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  discoveryHud: {
    flex: 1,
    alignItems: 'center',
    paddingRight: 44, // Balance the back button
  },
  hudBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  hudText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  detectionFlash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(255,255,255,0.4)',
    zIndex: 100,
  },
  safetyOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.85)',
    zIndex: 200,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
    gap: 20,
  },
  safetyTitle: {
    color: Colors.white,
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  safetyText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 20,
  },
  safetyBtn: {
    backgroundColor: Colors.white,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 30,
  },
  safetyBtnText: {
    color: Colors.black,
    fontSize: 16,
    fontWeight: '700',
  },
  errorContainer: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  errorTitle: {
    color: '#FFF',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 20,
    marginBottom: 10,
    textAlign: 'center',
  },
  errorText: {
    color: '#A0A0A0',
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 30,
  },
  retryBtn: {
    backgroundColor: Colors.white,
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 25,
  },
  retryBtnText: {
    color: Colors.black,
    fontWeight: '700',
    fontSize: 16,
  },
  // --- SENIOR BUSINESS CARD STYLES ---
  businessCard: {
    position: 'absolute',
    bottom: 40,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    gap: 12,
  },
  businessIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(139, 92, 246, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBusinessName: {
    color: Colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  cardOfferTitle: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 14,
    fontWeight: '600',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 12,
  },
  cardActionBtn: {
    flex: 1,
    height: 50,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtn: {
    backgroundColor: '#00C851', // Success green for primary action
  },
  cardBtnText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
  closeCardBtn: {
    position: 'absolute',
    top: -16,
    right: -8,
  },
});
