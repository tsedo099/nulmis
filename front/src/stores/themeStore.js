import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export function applyThemeClass() {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add('dark')
}

export const useThemeStore = create(
  persist(
    (set) => ({
      mode: 'dark',
      setMode: () => {
        applyThemeClass()
        set({ mode: 'dark' })
      },
      toggleMode: () => {
        applyThemeClass()
        set({ mode: 'dark' })
      },
    }),
    {
      name: 'connect-theme',
      partialize: (s) => ({ mode: s.mode }),
      merge: (_persistedState, currentState) => ({
        ...currentState,
        mode: 'dark',
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return
        state.mode = 'dark'
        applyThemeClass()
      },
    },
  ),
)
