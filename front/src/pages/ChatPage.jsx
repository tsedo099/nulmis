import { clsx } from 'clsx'
import { ChannelSidebar } from '../components/layout/ChannelSidebar'
import { MessageThread } from '../components/chat/MessageThread'
import { useChatStore } from '../stores/chatStore'

export function ChatPage() {
  const activeChannelId = useChatStore((s) => s.activeChannelId)
  const hasActiveChat = Boolean(activeChannelId)

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className={clsx('min-h-0 min-w-0', hasActiveChat ? 'hidden md:flex' : 'flex w-full md:w-auto')}>
        <ChannelSidebar />
      </div>
      <div className={clsx('min-h-0 min-w-0 flex-1 overflow-hidden', hasActiveChat ? 'flex' : 'hidden md:flex')}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <MessageThread />
        </div>
      </div>
    </div>
  )
}
