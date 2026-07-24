import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { supabase } from '../lib/supabase';

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  currentRole: 'Passenger' | 'Driver';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  visible,
  onClose,
  currentRole,
}) => {
  const router = useRouter();

  const handleSignOut = async () => {
    onClose();
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.log('Signed out locally');
    }
    
    setTimeout(() => {
      try {
        if (router.canDismiss()) {
          router.dismissAll();
        }
      } catch (e) {
        // ignore navigation stack error
      }
      router.replace('/');
    }, 100);
  };

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          <View style={styles.header}>
            <Text style={styles.title}>Account Settings</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <Ionicons name="close" size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={styles.infoCard}>
            <Text style={styles.infoLabel}>ACCOUNT ROLE</Text>
            <View style={styles.roleRow}>
              <Ionicons
                name={currentRole === 'Passenger' ? 'bus-outline' : 'car-sport-outline'}
                size={20}
                color="#2563EB"
              />
              <Text style={styles.roleName}>{currentRole}</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.signOutBtn}
            activeOpacity={0.85}
            onPress={handleSignOut}
          >
            <Ionicons name="log-out-outline" size={18} color="#DC2626" style={{ marginRight: 6 }} />
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '800',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  infoLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 6,
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roleName: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '800',
  },
  signOutBtn: {
    backgroundColor: '#FEE2E2',
    paddingVertical: 14,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  signOutText: {
    color: '#DC2626',
    fontSize: 15,
    fontWeight: '800',
  },
});
