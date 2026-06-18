import { AIChatWidget } from './AIChatWidget'

export function AIChatDock() {
  return (
    <aside className="hidden h-full w-[22rem] shrink-0 border-l border-[color:var(--app-border)] bg-[color:var(--app-surface)]/94 xl:flex xl:flex-col">
      <div className="border-b border-[color:var(--app-border)] px-5 py-5">
        <h3 className="text-[1.05rem] font-semibold text-[color:var(--app-text)]">AI Chat Bot</h3>
        <p className="mt-2 text-sm leading-6 text-[color:var(--app-muted)]">
          Ask quick questions while you browse chats, groups, and friends.
        </p>
      </div>
      <div className="min-h-0 flex-1 p-4">
        <AIChatWidget compact className="h-full min-h-0" />
      </div>
    </aside>
  )
}
