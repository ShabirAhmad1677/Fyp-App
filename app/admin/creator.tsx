import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ViroARSceneNavigator } from '@reactvision/react-viro';
// @ts-ignore - Internal ReactVision API
import { requestRequiredPermissions } from '@reactvision/react-viro';
import { supabase } from '@/lib/supabase';
import Colors from '@/constants/colors';
import AdminARScene from '@/components/AR/AdminARScene';

export default function AdminCreatorScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [billboards, setBillboards] = useState<any[]>([]);
  const [selectedBillboard, setSelectedBillboard] = useState<any>(null);
  const [isHosting, setIsHosting] = useState(false);
  const [hasPermissions, setHasPermissions] = useState(false);
  const [scanStatus, setScanStatus] = useState<'idle' | 'scanning' | 'hosting' | 'success'>('idle');

  useEffect(() => {
    const setup = async () => {
      // 1. Critical Security Layer: Auth Check
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        Alert.alert("Authentication Required", "Please log in as an admin to map billboards.");
        router.replace('/(auth)/login');
        return;
      }

      // 2. Initializing AR Permissions
      await requestRequiredPermissions();
      setHasPermissions(true);
      fetchBillboards();
    };
    setup();
  }, []);

  const fetchBillboards = async () => {
    const { data, error } = await supabase
      .from('billboards')
      .select('*')
      .order('name');

    if (data) setBillboards(data);
  };

  const onAnchorHosted = async (anchorId: string) => {
    if (!selectedBillboard) return;

    setScanStatus('success');
    setIsHosting(false);

    try {
      setLoading(true);
      const { error } = await supabase
        .from('billboards')
        .update({ cloud_anchor_id: anchorId })
        .eq('id', selectedBillboard.id);

      if (error) throw error;

      Alert.alert(
        "Success!",
        `Cloud Anchor hosted and saved for ${selectedBillboard.name}`,
        [{ text: "OK", onPress: () => router.back() }]
      );
    } catch (err: any) {
      Alert.alert("Error saving anchor", err.message);
    } finally {
      setLoading(false);
    }
  };

  const startHosting = () => {
    if (!selectedBillboard) {
      Alert.alert("Select a Billboard", "Please pick which billboard you are mapping.");
      return;
    }
    setScanStatus('hosting');
    setIsHosting(true);
  };

  if (!hasPermissions) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.white} />
        <Text style={styles.statusText}>Initializing AR Permissions...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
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
              {billboards.map(bb => (
                <TouchableOpacity
                  key={bb.id}
                  style={[styles.bbItem, selectedBillboard?.id === bb.id && styles.bbItemSelected]}
                  onPress={() => setSelectedBillboard(bb)}
                >
                  <Text style={[styles.bbName, selectedBillboard?.id === bb.id && styles.bbNameSelected]}>{bb.name}</Text>
                </TouchableOpacity>
              ))}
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
  bbItem: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#333',
    marginRight: 8,
  },
  bbItemSelected: {
    backgroundColor: Colors.white,
  },
  bbName: {
    color: Colors.white,
    fontWeight: '600',
  },
  bbNameSelected: {
    color: Colors.black,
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
