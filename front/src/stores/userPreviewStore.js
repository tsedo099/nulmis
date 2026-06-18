import { create } from 'zustand'

export function getPreviewAnchorRect(node) {
  if (!node || typeof node.getBoundingClientRect !== 'function') return null

  const rect = node.getBoundingClientRect()
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  }
}

export const useUserPreviewStore = create((set) => ({
  previewUserId: '',
  previewSnapshot: null,
  previewAnchorRect: null,
  openPreview: ({ userId, snapshot = null, anchorRect = null }) =>
    set({
      previewUserId: userId || '',
      previewSnapshot: snapshot,
      previewAnchorRect: anchorRect,
    }),
  closePreview: () =>
    set({
      previewUserId: '',
      previewSnapshot: null,
      previewAnchorRect: null,
    }),
}))
