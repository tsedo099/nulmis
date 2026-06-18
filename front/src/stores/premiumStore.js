import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_PREMIUM_BUBBLE_ID, sanitizePremiumBubbleId } from '../lib/premiumThemes'

export const usePremiumStore = create(
  persist(
    (set) => ({
      selectedBubbleId: DEFAULT_PREMIUM_BUBBLE_ID,
      setSelectedBubbleId: (selectedBubbleId) =>
        set({
          selectedBubbleId: sanitizePremiumBubbleId(selectedBubbleId),
        }),
    }),
    {
      name: 'connect-premium-lab',
      partialize: (state) => ({
        selectedBubbleId: state.selectedBubbleId,
      }),
    },
  ),
)
