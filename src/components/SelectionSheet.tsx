import React, { useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';

interface SelectionItem {
  id: string;
  label: string;
  color?: string;
}

interface SelectionSheetProps {
  visible: boolean;
  title: string;
  items: SelectionItem[];
  selectedId?: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  anchorTop?: number;
}

export function SelectionSheet({ visible, title, items, selectedId, onSelect, onClose, anchorTop }: SelectionSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const isDropdown = anchorTop !== undefined;
  const top = Math.max(insets.top + 8, Math.min(anchorTop ?? 0, height - insets.bottom - 140));

  useEffect(() => {
    if (visible) setMounted(true);
    const animation = Animated.timing(progress, { toValue: visible ? 1 : 0, duration: visible ? 220 : 160, useNativeDriver: true });
    animation.start(({ finished }) => { if (finished && !visible) setMounted(false); });
    return () => animation.stop();
  }, [visible, progress]);

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.32)', opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close selection" accessibilityRole="button" />
        </Animated.View>
        <Animated.View pointerEvents={visible ? 'auto' : 'none'} accessibilityViewIsModal onAccessibilityEscape={onClose} style={[
          styles.sheet,
          isDropdown && styles.dropdown,
          { backgroundColor: colors.card, maxHeight: isDropdown ? Math.min(height * 0.7, height - top - insets.bottom - 16) : height * 0.7,
            paddingBottom: isDropdown ? 8 : Math.max(insets.bottom, 20),
            ...(isDropdown ? { top } : {}), opacity: progress,
            transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [isDropdown ? -16 : 40, 0] }) }],
          },
        ]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
            <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={23} color={colors.subtext} />
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {items.length === 0 && <Text style={[styles.empty, { color: colors.subtext }]}>No options available</Text>}
            {items.map((item) => {
              const selected = item.id === selectedId;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => { onSelect(item.id); onClose(); }}
                  style={({ pressed }) => [styles.option, { borderTopColor: colors.divider, backgroundColor: pressed ? colors.iconBgDefault : colors.card }]}
                >
                  {item.color && <View style={[styles.routeMark, { backgroundColor: item.color }]} />}
                  <Text style={[styles.label, { color: colors.text, fontWeight: selected ? '600' : '400' }]}>{item.label}</Text>
                  {selected && <Ionicons name="checkmark" size={21} color={colors.primary} />}
                </Pressable>
              );
            })}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, flexShrink: 1 },
  dropdown: { position: 'absolute', left: 16, right: 16, borderRadius: 24, shadowColor: '#101820', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.14, shadowRadius: 18, elevation: 12 },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 12, gap: 16 },
  title: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.5 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  option: { minHeight: 60, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', gap: 14, borderTopWidth: StyleSheet.hairlineWidth },
  routeMark: { width: 4, height: 22, borderRadius: 2 },
  label: { flex: 1, fontSize: 16, lineHeight: 23 },
  empty: { paddingVertical: 24, fontSize: 15 },
});
