import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { SelectionSheet } from './SelectionSheet';

export interface RouteItem {
  id: string;
  name: string;
  code: string;
  color: string;
}

interface RouteTabSelectorProps {
  routes: RouteItem[];
  selectedRouteId: string | null;
  onSelectRoute: (route: RouteItem) => void;
}

export function RouteTabSelector({ routes, selectedRouteId, onSelectRoute }: RouteTabSelectorProps) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<View>(null);
  const [anchorTop, setAnchorTop] = useState<number>();
  const selected = routes.find((route) => route.id === selectedRouteId);

  return (
    <>
      <Pressable
        ref={triggerRef}
        style={styles.trigger}
        onPress={() => triggerRef.current?.measureInWindow((_x, y, _width, height) => {
          setAnchorTop(y + height + 8);
          setOpen(true);
        })}
        accessibilityRole="button"
        accessibilityLabel={`Route: ${selected?.name || 'Select route'}`}
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
      >
        <View style={[styles.routeMark, { backgroundColor: selected?.color || colors.borderStrong }]} />
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{selected?.name || 'Select route'}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={colors.subtext} />
      </Pressable>
      <SelectionSheet
        visible={open}
        anchorTop={anchorTop}
        title="Choose route"
        items={routes.map((route) => ({ id: route.id, label: route.name, color: route.color }))}
        selectedId={selectedRouteId}
        onSelect={(id) => { const route = routes.find((item) => item.id === id); if (route) onSelectRoute(route); }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 12 },
  routeMark: { width: 4, height: 22, borderRadius: 2 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', letterSpacing: -0.3 },
});
