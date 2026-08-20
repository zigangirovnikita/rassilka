const DEFAULT_PROFILE_DATA = {
  bases: [],
  firstMessages: [],
  mailingDraft: { baseId: '', sendMode: 'new', firstMessageId: '', uniqueness: 'partial' },
  mailingQueue: [],
  mailingCapabilities: { realSendEnabled: false },
  localKeys: { aiApiKey: '' }
};

const EMPTY_PROFILE_DATA = {
  bases: [],
  firstMessages: [],
  mailingDraft: { baseId: '', sendMode: 'new', firstMessageId: '', uniqueness: 'partial' },
  mailingQueue: [],
  mailingCapabilities: { realSendEnabled: false },
  localKeys: { aiApiKey: '' }
};

export const DEFAULT_LIBRARY = {
  instagramProfiles: [],
  activeInstagramProfileId: '',
  profileData: {}
};

export function ensureProfileLibrary(library, account, accounts = []) {
  const current = library || DEFAULT_LIBRARY;
  const backendProfiles = (accounts.length ? accounts : account ? [account] : [])
    .filter(item => item?.instagramProfileId)
    .map(item => ({
      id: item.instagramProfileId,
      username: item.username || 'instagram',
      connected: Boolean(item.connected),
      isBackend: true
    }));
  const fallbackId = account?.instagramProfileId || backendProfiles[0]?.id || current.activeInstagramProfileId || 'igp_local_default';
  const profiles = current.instagramProfiles?.length ? [...current.instagramProfiles] : [];
  for (const profile of backendProfiles) {
    const index = profiles.findIndex(item => item.id === profile.id);
    if (index >= 0) profiles[index] = { ...profiles[index], ...profile };
    else profiles.push(profile);
  }
  const legacyData = pickLegacyData(current);
  const profileData = { ...(current.profileData || {}) };
  const fallbackProfile = profiles.find(profile => profile.id === fallbackId);
  if (!profileData[fallbackId]) profileData[fallbackId] = legacyData || (fallbackProfile?.connected ? DEFAULT_PROFILE_DATA : EMPTY_PROFILE_DATA);
  for (const profile of profiles) {
    if (!profileData[profile.id]) profileData[profile.id] = profile.id === fallbackId ? DEFAULT_PROFILE_DATA : EMPTY_PROFILE_DATA;
  }
  return {
    ...current,
    instagramProfiles: profiles,
    activeInstagramProfileId: profiles.some(profile => profile.id === current.activeInstagramProfileId) ? current.activeInstagramProfileId : fallbackId,
    profileData
  };
}

export function getActiveProfile(library) {
  return library.instagramProfiles?.find(profile => profile.id === library.activeInstagramProfileId) || library.instagramProfiles?.[0] || null;
}

export function getActiveProfileData(library) {
  const profile = getActiveProfile(library);
  return { ...EMPTY_PROFILE_DATA, ...(profile ? library.profileData?.[profile.id] : null) };
}

export function patchActiveProfileData(library, patch) {
  const profile = getActiveProfile(library);
  if (!profile) return library;
  return patchProfileData(library, profile.id, patch);
}

export function patchProfileData(library, profileId, patch) {
  if (!profileId) return library;
  const currentData = { ...EMPTY_PROFILE_DATA, ...(library.profileData?.[profileId] || {}) };
  return {
    ...library,
    profileData: {
      ...(library.profileData || {}),
      [profileId]: { ...currentData, ...(library.profileData?.[profileId] || {}), ...patch }
    }
  };
}

export function addLocalInstagramProfile(library) {
  const id = `igp_local_${Date.now().toString(36)}`;
  const profile = { id, username: `account_${(library.instagramProfiles?.length || 0) + 1}`, connected: false, isBackend: false };
  return {
    ...library,
    activeInstagramProfileId: id,
    instagramProfiles: [...(library.instagramProfiles || []), profile],
    profileData: { ...(library.profileData || {}), [id]: EMPTY_PROFILE_DATA }
  };
}

function pickLegacyData(library) {
  if (!library.bases && !library.firstMessages && !library.mailingDraft && !library.mailingQueue && !library.localKeys) return null;
  return {
    bases: library.bases || DEFAULT_PROFILE_DATA.bases,
    firstMessages: library.firstMessages || DEFAULT_PROFILE_DATA.firstMessages,
    mailingDraft: library.mailingDraft || DEFAULT_PROFILE_DATA.mailingDraft,
    mailingQueue: library.mailingQueue || [],
    localKeys: library.localKeys || { aiApiKey: '' }
  };
}
