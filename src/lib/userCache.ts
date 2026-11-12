import { supabase } from './supabase';

export interface UserProfileCache {
  id: string;
  name: string;
  email: string;
  initials: string;
}

let cachedProfile: UserProfileCache | null = null;

export const getCachedProfile = (): UserProfileCache | null => cachedProfile;

export const setCachedProfile = (profile: UserProfileCache | null) => {
  cachedProfile = profile;
};

export const loadUserProfile = async (): Promise<UserProfileCache | null> => {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;

    const user = session.user;
    let name = user.user_metadata?.full_name || '';
    const email = user.email || '';

    // Fetch up-to-date full_name from profiles table
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', user.id)
        .single();
      if (profile?.full_name) {
        name = profile.full_name;
      }
    } catch (e) {
      // ignore
    }

    if (!name && email) {
      const prefix = email.split('@')[0];
      name = prefix.charAt(0).toUpperCase() + prefix.slice(1);
    }

    const nameParts = (name || 'User').trim().split(/\s+/);
    let initials = 'BU';
    if (nameParts.length >= 2) {
      initials = (nameParts[0].charAt(0) + nameParts[1].charAt(0)).toUpperCase();
    } else if (nameParts.length === 1 && nameParts[0].length > 0) {
      initials = nameParts[0].slice(0, 2).toUpperCase();
    }

    const result: UserProfileCache = {
      id: user.id,
      name: name || 'User',
      email,
      initials,
    };

    cachedProfile = result;
    return result;
  } catch (e) {
    return cachedProfile;
  }
};
