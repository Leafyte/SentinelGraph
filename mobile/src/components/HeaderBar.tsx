import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, Fonts, Radii } from '../theme/tokens';

interface HeaderBarProps {
  online: boolean;
  customerName: string;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({ online, customerName }) => (
  <View style={styles.bar}>
    <View style={styles.brandRow}>
      <View style={styles.monogram}>
        <Text style={styles.monogramText}>SB</Text>
      </View>
      <View style={styles.brandCopy}>
        <Text style={styles.bankName}>SUSHEVA BANK</Text>
        <Text style={styles.subText} numberOfLines={1}>
          SENTINELGRAPH · {customerName.toUpperCase()}
        </Text>
      </View>
    </View>

    <View style={[styles.livePill, online ? styles.liveOnline : styles.liveOffline]}>
      <View style={[styles.dot, { backgroundColor: online ? Colors.emerald : Colors.primary400 }]} />
      <Text style={[styles.liveText, { color: online ? Colors.emerald : Colors.primary200 }]}>
        {online ? 'LIVE' : 'OFFLINE'}
      </Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  bar: {
    backgroundColor: Colors.darkSurface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.darkBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  monogram: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: Colors.primary500,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    fontFamily: Fonts.monoBold,
    fontSize: 13,
    color: Colors.white,
    letterSpacing: 0.5,
  },
  brandCopy: {
    flex: 1,
  },
  bankName: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: Colors.white,
    letterSpacing: 0.4,
  },
  subText: {
    fontFamily: Fonts.monoRegular,
    fontSize: 9,
    color: Colors.textSubtle,
    letterSpacing: 0.6,
    marginTop: 1,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radii.badge,
    borderWidth: 1,
  },
  liveOnline: {
    backgroundColor: 'rgba(21,190,116,0.12)',
    borderColor: 'rgba(21,190,116,0.35)',
  },
  liveOffline: {
    backgroundColor: 'rgba(231,74,68,0.16)',
    borderColor: 'rgba(231,74,68,0.45)',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveText: {
    fontFamily: Fonts.monoBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
});
