import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export const useLanguageStore = create(
  persist(
    (set) => ({
      language: 'mn',
      setLanguage: (language) => set({ language }),
    }),
    {
      name: 'connect-language',
      partialize: (state) => ({
        language: state.language,
      }),
    },
  ),
)
