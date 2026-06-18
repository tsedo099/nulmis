import { motion } from 'framer-motion'
import { useEffect } from 'react'
import { useChatStore, useStoryStore } from '../../stores/chatStore'

const MotionButton = motion.button

export function StoriesRail() {
  const channels = useChatStore((s) => s.channels)
  const setActiveChannelId = useChatStore((s) => s.setActiveChannelId)
  const stories = useStoryStore((s) => s.stories)
  const syncFromChannels = useStoryStore((s) => s.syncFromChannels)
  const markSeen = useStoryStore((s) => s.markSeen)

  useEffect(() => {
    syncFromChannels(channels)
  }, [channels, syncFromChannels])

  return (
    <div className="border-b border-[color:var(--app-border)] bg-[color:var(--app-surface)]/82 px-4 py-3 backdrop-blur-2xl">
      <div className="flex gap-3 overflow-x-auto pb-1">
        {stories.map((story) => (
          <MotionButton
            key={story.id}
            type="button"
            whileHover={{ y: -2, scale: 1.03 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              markSeen(story.id)
              setActiveChannelId(story.id)
            }}
            className="group flex shrink-0 flex-col items-center gap-2"
          >
            <span className="relative flex h-16 w-16 items-center justify-center">
              <span
                className={`absolute inset-0 rounded-full blur-md transition-opacity duration-300 ${
                  story.seen ? 'opacity-10' : 'opacity-20'
                }`}
                style={{
                  background: 'radial-gradient(circle, rgba(255,255,255,0.12), transparent 70%)',
                }}
              />
              <span
                className="relative flex h-14 w-14 items-center justify-center rounded-full border text-sm font-semibold text-[color:var(--app-text)] ring-1 ring-white/10"
                style={{
                  background: 'linear-gradient(145deg, rgba(28,32,40,0.96), rgba(15,18,24,0.98))',
                  borderColor: story.seen ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.18)',
                  boxShadow: story.seen ? 'none' : '0 0 0 1px rgba(255,255,255,0.04), 0 10px 24px -14px rgba(0,0,0,0.8)',
                }}
              >
                {story.userName.slice(0, 1).toUpperCase()}
              </span>
              <span className="sidebar-online-pulse absolute bottom-1 right-1 h-3 w-3 rounded-full bg-[color:var(--app-online)]" />
            </span>
            <span className="max-w-[4.8rem] truncate text-[0.68rem] text-[color:var(--app-muted)] transition-colors duration-300 group-hover:text-[color:var(--app-text)]">
              {story.userName}
            </span>
          </MotionButton>
        ))}
      </div>
    </div>
  )
}
