import { useNavigate } from 'react-router-dom'
import { AIChatWidget } from './AIChatWidget'

export function AIChatPanel() {
  const navigate = useNavigate()

  return (
    <AIChatWidget
      title="Chat Bot"
      sessionId="connect-ai-chat"
      showClose
      onClose={() => navigate('/chat')}
    />
  )
}
