import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_500Medium,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';
import {
  SpaceMono_400Regular,
  SpaceMono_700Bold,
} from '@expo-google-fonts/space-mono';

import { mobileApi } from './src/api/client';
import { HeaderBar } from './src/components/HeaderBar';
import { HomeScreen } from './src/screens/HomeScreen';
import { FileComplaintScreen } from './src/screens/FileComplaintScreen';
import { TrackComplaintsScreen } from './src/screens/TrackComplaintsScreen';
import { DEMO_CUSTOMER_PROFILES, SettingsScreen } from './src/screens/SettingsScreen';
import { Colors, Fonts } from './src/theme/tokens';
import { ComplaintItem, CustomerProfile } from './src/types';

type TabKey = 'home' | 'file' | 'track' | 'settings';

export default function App() {
  const [fontsLoaded] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_700Bold,
    SpaceMono_400Regular,
    SpaceMono_700Bold,
  });

  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [profile, setProfile] = useState<CustomerProfile>(DEMO_CUSTOMER_PROFILES[0]);
  const [preselectedCategory, setPreselectedCategory] = useState<string | undefined>(undefined);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintItem | null>(null);
  const [online, setOnline] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const syncData = useCallback(async () => {
    setRefreshing(true);
    try {
      await mobileApi.getHealth();
      setOnline(true);
      setConnectionError(null);
      const res = await mobileApi.listComplaints({ limit: 50 });
      setComplaints(res.items || []);
    } catch (err) {
      setOnline(false);
      setConnectionError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    syncData();
  }, [syncData]);

  const handleStartFiling = (categoryId?: string) => {
    setPreselectedCategory(categoryId);
    setActiveTab('file');
  };

  const handleComplaintSubmitted = (created: ComplaintItem) => {
    setComplaints((prev) => [created, ...prev.filter((c) => c.complaint_id !== created.complaint_id)]);
  };

  const handleViewTracking = (item: ComplaintItem) => {
    setSelectedComplaint(item);
    setActiveTab('track');
  };

  if (!fontsLoaded) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={Colors.primary500} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.safeTop} edges={['top']}>
        <HeaderBar online={online} customerName={profile.name} />
      </SafeAreaView>

      <View style={styles.main}>
        {activeTab === 'home' && (
          <HomeScreen
            profile={profile}
            complaints={complaints}
            refreshing={refreshing}
            online={online}
            connectionError={connectionError}
            onRefresh={syncData}
            onStartFiling={handleStartFiling}
            onOpenTracking={() => setActiveTab('track')}
            onSelectComplaint={handleViewTracking}
          />
        )}

        {activeTab === 'file' && (
          <FileComplaintScreen
            profile={profile}
            initialCategory={preselectedCategory}
            onSubmitted={handleComplaintSubmitted}
            onViewTracking={handleViewTracking}
          />
        )}

        {activeTab === 'track' && (
          <TrackComplaintsScreen
            complaints={complaints}
            refreshing={refreshing}
            onRefresh={syncData}
            selectedComplaint={selectedComplaint}
            onSelectComplaint={setSelectedComplaint}
            onStartFiling={() => handleStartFiling()}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            profile={profile}
            onChangeProfile={setProfile}
            onApiUrlUpdated={syncData}
          />
        )}
      </View>

      {/* Unit21 Bottom Tab Navigation */}
      <SafeAreaView style={styles.safeBottom} edges={['bottom']}>
        <View style={styles.tabBar}>
          {(
            [
              { key: 'home', label: 'Home', icon: 'grid' },
              { key: 'file', label: 'File Report', icon: 'plus-circle', primary: true },
              { key: 'track', label: 'Complaints', icon: 'shield', badge: complaints.length },
              { key: 'settings', label: 'Server', icon: 'sliders' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.key;
            const iconColor = active
              ? 'primary' in t && t.primary
                ? Colors.primary500
                : Colors.accent500
              : Colors.textSubtle;

            return (
              <Pressable
                key={t.key}
                onPress={() => setActiveTab(t.key)}
                style={styles.tabItem}
              >
                <View
                  style={[
                    styles.tabIndicator,
                    active && {
                      backgroundColor:
                        'primary' in t && t.primary ? Colors.primary500 : Colors.accent500,
                    },
                  ]}
                />
                <View style={styles.tabIconWrap}>
                  <Feather name={t.icon} size={19} color={iconColor} />
                  {'badge' in t && t.badge > 0 && (
                    <View style={styles.tabBadge}>
                      <Text style={styles.tabBadgeText}>{t.badge > 99 ? '99+' : t.badge}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: Colors.darkSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeTop: {
    backgroundColor: Colors.darkSurface,
  },
  main: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  safeBottom: {
    backgroundColor: Colors.card,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: Colors.card,
    paddingBottom: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 0,
    gap: 3,
  },
  tabIndicator: {
    height: 3,
    width: 32,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: 'transparent',
    marginBottom: 6,
  },
  tabIconWrap: {
    position: 'relative',
  },
  tabBadge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.primary500,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  tabBadgeText: {
    fontFamily: Fonts.monoBold,
    fontSize: 9,
    color: Colors.white,
  },
  tabLabel: {
    fontFamily: Fonts.monoBold,
    fontSize: 9.5,
    color: Colors.textSubtle,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  tabLabelActive: {
    color: Colors.ink,
  },
});
