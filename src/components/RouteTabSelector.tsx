import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';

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

export const RouteTabSelector: React.FC<RouteTabSelectorProps> = ({
  routes,
  selectedRouteId,
  onSelectRoute,
}) => {
  return (
    <View style={styles.tabContainer}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollTabs}>
        {routes.map((route) => {
          const isSelected = selectedRouteId === route.id;
          return (
            <TouchableOpacity
              key={route.id}
              style={[styles.tabItem, isSelected && styles.activeTabItem]}
              onPress={() => onSelectRoute(route)}
            >
              <Text style={[styles.tabText, isSelected && styles.activeTabText]}>
                {route.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  tabContainer: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  scrollTabs: {
    paddingHorizontal: 16,
    gap: 8,
  },
  tabItem: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
  },
  activeTabItem: {
    backgroundColor: '#2563EB',
  },
  tabText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
  activeTabText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
