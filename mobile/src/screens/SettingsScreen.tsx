import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  getDefaultApiBaseUrl,
  getExpoHostIp,
  loadApiBaseUrl,
  mobileApi,
  resetApiBaseUrl,
  saveApiBaseUrl,
} from '../api/client';
import { U21Badge, U21Button, U21Card, U21SectionHeader } from '../components/Unit21UI';
import { Colors, Fonts, Radii } from '../theme/tokens';
import { CustomerProfile, HealthResponse } from '../types';

export const DEMO_CUSTOMER_PROFILES: CustomerProfile[] = [
  {
    name: 'Priya Nair',
    accountId: 'ACC_0001',
    phone: '+91 98450 22109',
    branch: 'Bengaluru · Indiranagar',
  },
  {
    name: 'Rohan Deshmukh',
    accountId: 'ACC_0002',
    phone: '+91 98201 77430',
    branch: 'Mumbai · Bandra Kurla',
  },
  {
    name: 'Ananya Iyer',
    accountId: 'ACC_0003',
    phone: '+91 98409 11852',
    branch: 'Chennai · T Nagar',
  },
];

interface SettingsScreenProps {
  profile: CustomerProfile;
  onChangeProfile: (p: CustomerProfile) => void;
  onApiUrlUpdated: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  profile,
  onChangeProfile,
  onApiUrlUpdated,
}) => {
  const [urlInput, setUrlInput] = useState(getDefaultApiBaseUrl());
  const [testing, setTesting] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    loadApiBaseUrl().then(setUrlInput);
  }, []);

  const handleSaveAndTest = async () => {
    setTesting(true);
    setStatusError(null);
    setSavedNotice(null);
    try {
      const cleaned = await saveApiBaseUrl(urlInput);
      setUrlInput(cleaned);
      const res = await mobileApi.getHealth();
      setHealth(res);
      setSavedNotice(`Connected to ${res.service} v${res.version} (${res.status}).`);
      onApiUrlUpdated();
    } catch (err) {
      setHealth(null);
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const detectedLanIp = getExpoHostIp();

  const handleResetAuto = async () => {
    setTesting(true);
    setStatusError(null);
    setSavedNotice(null);
    try {
      const autoUrl = await resetApiBaseUrl();
      setUrlInput(autoUrl);
      const res = await mobileApi.getHealth();
      setHealth(res);
      setSavedNotice(`Auto-connected to ${autoUrl} (${res.service} v${res.version}).`);
      onApiUrlUpdated();
    } catch (err) {
      setHealth(null);
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <U21SectionHeader
        eyebrow="CONNECTION & IDENTITY"
        title="Server & Customer Profile"
        subtitle="Point the mobile app to your local FastAPI backend and choose a demo customer account."
      />

      {/* Backend Connection Card */}
      <U21Card topAccent={Colors.accent500} style={styles.card}>
        <Text style={styles.cardTitle}>SentinelGraph Backend API URL</Text>
        <Text style={styles.cardDesc}>
          {detectedLanIp ? (
            <>
              Auto-detected your Mac LAN IP via Expo Go:{' '}
              <Text style={styles.code}>http://{detectedLanIp}:8000/api</Text>. Make sure uvicorn is started with{' '}
              <Text style={styles.code}>--host 0.0.0.0 --port 8000</Text>.
            </>
          ) : (
            <>
              Use <Text style={styles.code}>http://localhost:8000/api</Text> on iOS Simulator / Web,{' '}
              <Text style={styles.code}>http://10.0.2.2:8000/api</Text> on Android Emulator, or your Mac&apos;s LAN IP
              with uvicorn bound to <Text style={styles.code}>--host 0.0.0.0</Text>.
            </>
          )}
        </Text>

        <TextInput
          value={urlInput}
          onChangeText={setUrlInput}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://10.141.144.46:8000/api"
          placeholderTextColor={Colors.textSubtle}
          style={styles.input}
        />

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2 }}>
            <U21Button
              label={testing ? 'Testing…' : 'Save & Test'}
              icon="activity"
              variant="accent"
              loading={testing}
              onPress={handleSaveAndTest}
              fullWidth
            />
          </View>
          <View style={{ flex: 1 }}>
            <U21Button
              label="Auto LAN"
              icon="wifi"
              variant="outline"
              disabled={testing}
              onPress={handleResetAuto}
              fullWidth
            />
          </View>
        </View>

        {savedNotice && (
          <View style={styles.okBox}>
            <Feather name="check-circle" size={14} color={Colors.emeraldText} />
            <Text style={styles.okText}>{savedNotice}</Text>
          </View>
        )}

        {statusError && (
          <View style={styles.errBox}>
            <Feather name="alert-circle" size={14} color={Colors.primary700} />
            <Text style={styles.errText}>Connection failed: {statusError}</Text>
          </View>
        )}

        {health && (
          <View style={styles.healthStrip}>
            <U21Badge label={`STATUS: ${health.status}`} tone="emerald" />
            {health.llm_provider ? <U21Badge label={`LLM: ${health.llm_provider}`} tone="cyan" /> : null}
            <U21Badge label={health.data_ready ? 'LEDGER READY' : 'SEEDING'} tone="dark" />
          </View>
        )}
      </U21Card>

      {/* Customer Identity Switcher */}
      <U21Card topAccent={Colors.navy} style={styles.card}>
        <Text style={styles.cardTitle}>Susheva Bank Customer Profile</Text>
        <Text style={styles.cardDesc}>
          Pre-fills your name, account ID, and phone number in the complaint filing wizard.
        </Text>

        <View style={styles.profileList}>
          {DEMO_CUSTOMER_PROFILES.map((p) => {
            const active = p.accountId === profile.accountId && p.name === profile.name;
            const detectedLanIp = getExpoHostIp();

  const handleResetAuto = async () => {
    setTesting(true);
    setStatusError(null);
    setSavedNotice(null);
    try {
      const autoUrl = await resetApiBaseUrl();
      setUrlInput(autoUrl);
      const res = await mobileApi.getHealth();
      setHealth(res);
      setSavedNotice(`Auto-connected to ${autoUrl} (${res.service} v${res.version}).`);
      onApiUrlUpdated();
    } catch (err) {
      setHealth(null);
      setStatusError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
              <Pressable
                key={p.accountId}
                onPress={() => onChangeProfile(p)}
                style={[styles.profileRow, active && styles.profileRowActive]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.profileName}>{p.name}</Text>
                  <Text style={styles.profileMeta}>
                    {p.accountId} · {p.branch}
                  </Text>
                  <Text style={styles.profilePhone}>{p.phone}</Text>
                </View>
                {active ? (
                  <U21Badge label="ACTIVE" tone="coral" solid />
                ) : (
                  <Feather name="chevron-right" size={16} color={Colors.textSubtle} />
                )}
              </Pressable>
            );
          })}
        </View>
      </U21Card>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  container: {
    padding: 16,
    gap: 16,
    paddingBottom: 28,
  },
  card: {
    gap: 12,
  },
  cardTitle: {
    fontFamily: Fonts.sansBold,
    fontSize: 15,
    color: Colors.ink,
  },
  cardDesc: {
    fontFamily: Fonts.sansRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.textMuted,
  },
  code: {
    fontFamily: Fonts.monoBold,
    fontSize: 11,
    color: Colors.ink,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.control,
    backgroundColor: Colors.card,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: Fonts.monoRegular,
    fontSize: 12,
    color: Colors.ink,
  },
  okBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: Radii.control,
    backgroundColor: Colors.emeraldBg,
    borderWidth: 1,
    borderColor: Colors.emerald,
  },
  okText: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.emeraldText,
  },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: Radii.control,
    backgroundColor: Colors.primary50,
    borderWidth: 1,
    borderColor: Colors.primary200,
  },
  errText: {
    flex: 1,
    fontFamily: Fonts.monoRegular,
    fontSize: 11,
    color: Colors.primary700,
  },
  healthStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  profileList: {
    gap: 8,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radii.panel,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.canvas,
  },
  profileRowActive: {
    borderColor: Colors.primary500,
    backgroundColor: Colors.primary50,
  },
  profileName: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: Colors.ink,
  },
  profileMeta: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.textMuted,
    marginTop: 2,
  },
  profilePhone: {
    fontFamily: Fonts.monoRegular,
    fontSize: 10.5,
    color: Colors.accent700,
    marginTop: 1,
  },
});
