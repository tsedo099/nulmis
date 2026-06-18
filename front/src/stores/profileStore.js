import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const useProfileStore = create(
  persist(
    (set) => ({
      profileOwnerId: null,
      displayName: 'Таны нэр',
      bio: 'Шинэ хэрэглэгчийн профайл',
      avatarDataUrl: null,
      avatarIcon: '',
      avatarDisplayMode: 'image',
      setDisplayName: (displayName) => set({ displayName }),
      setBio: (bio) => set({ bio }),
      setAvatarDataUrl: (avatarDataUrl) =>
        set({
          avatarDataUrl,
          avatarDisplayMode: avatarDataUrl ? 'image' : 'initials',
        }),
      setAvatarIcon: (avatarIcon) =>
        set({
          avatarIcon,
          avatarDisplayMode: avatarIcon ? 'icon' : 'initials',
        }),
      syncFromUser: (user) =>
        set((state) => {
          if (!user?.id) {
            return {
              profileOwnerId: null,
              displayName: 'Таны нэр',
              bio: 'Шинэ хэрэглэгчийн профайл',
              avatarDataUrl: null,
              avatarIcon: '',
              avatarDisplayMode: 'initials',
            }
          }

          if (state.profileOwnerId === user.id) {
            const nextAvatar = user.profileImageUrl || null
            if (nextAvatar === state.avatarDataUrl) return state

            return {
              avatarDataUrl: nextAvatar,
              avatarDisplayMode: state.avatarDisplayMode === 'icon' ? 'icon' : nextAvatar ? 'image' : 'initials',
            }
          }

          return {
            profileOwnerId: user.id,
            displayName: user.username || user.email || 'Шинэ хэрэглэгч',
            bio: `${user.email || 'Хэрэглэгч'} профайлдаа тавтай морил.`,
            avatarDataUrl: user.profileImageUrl || null,
            avatarIcon: '',
            avatarDisplayMode: user.profileImageUrl ? 'image' : 'initials',
          }
        }),
      clearAvatar: () => set({ avatarDataUrl: null, avatarIcon: '', avatarDisplayMode: 'initials' }),
    }),
    {
      name: 'connect-profile',
      partialize: (s) => ({
        profileOwnerId: s.profileOwnerId,
        displayName: s.displayName,
        bio: s.bio,
        avatarDataUrl: s.avatarDataUrl,
        avatarIcon: s.avatarIcon,
        avatarDisplayMode: s.avatarDisplayMode,
      }),
    },
  ),
)
