import { useState } from 'react'
import { RequestStateCard } from '../feedback/RequestStateCard'
import { APP_CONFIG } from '../../lib/appConfig'
import { normalizeAppError } from '../../lib/apiClient'
import { friendlyErrorMessage, useTranslation } from '../../lib/i18n'
import { getAiSearchPostUrl, postAiSearch } from '../../lib/aiSearchApi'

function normalizeQuery(value) {
  return value.trim().replace(/\s+/g, ' ')
}

function mapRows(rows) {
  return rows.map((row, index) => ({
    id: String(row.id ?? index),
    title: row.title || row.content_snippet || `Result #${index + 1}`,
    subtitle: row.subtitle || '',
    snippet: row.content_snippet || row.normalized_text || row.snippet || '',
    score: typeof row.score === 'number' ? row.score : row.similarity,
    kind: row.kind || 'result',
  }))
}

function mockResults(query) {
  return [
    {
      id: '1',
      title: 'AI search mock result',
      snippet: `Dev fallback result for "${query}".`,
      score: 0.92,
    },
    {
      id: '2',
      title: 'Chat platform search',
      snippet: 'Channels, messages, reactions, presence, and semantic retrieval sample data.',
      score: 0.81,
    },
    {
      id: '3',
      title: 'LiveKit room notes',
      snippet: 'JWT token, screen share, and real-time communication sample result.',
      score: 0.76,
    },
  ]
}

async function fetchAiResults(query) {
  const data = await postAiSearch({ query, top_k: 8 })
  if (data && Array.isArray(data.results)) {
    return { rows: mapRows(data.results), meta: data }
  }
  if (Array.isArray(data)) {
    return { rows: mapRows(data), meta: null }
  }
  return { rows: null, meta: null }
}

export function AISearchPanel() {
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [errorMeta, setErrorMeta] = useState(null)
  const [results, setResults] = useState([])
  const [metaNote, setMetaNote] = useState('')

  async function onSearch(event) {
    event.preventDefault()
    const query = normalizeQuery(q)
    if (!query) return

    setLoading(true)
    setError(null)
    setErrorMeta(null)
    setMetaNote('')

    try {
      const { rows, meta } = await fetchAiResults(query)
      if (rows?.length) {
        setResults(rows)
        if (meta?.description) setMetaNote(meta.description)
      } else if (APP_CONFIG.enableAiMockFallback) {
        setResults(mockResults(query))
        setMetaNote('AI response was empty. Showing dev fallback results.')
      } else {
        setResults([])
      }
    } catch (err) {
      const normalized = normalizeAppError(err, 'AI search failed')
      setError(normalized.message)
      setErrorMeta(normalized)
      setResults(APP_CONFIG.enableAiMockFallback ? mockResults(query) : [])
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
      <div className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4">
        <h1 className="text-lg font-semibold">AI Search</h1>
        <p className="mt-1 text-sm text-[color:var(--app-muted)]">
          <code className="rounded bg-[color:var(--app-surface-2)] px-1.5 py-0.5 text-[0.7rem]">POST /ai/search</code>
          <span className="ml-2">Semantic search over chat messages and users.</span>
          <span className="mt-1 block text-[0.7rem] opacity-90">{getAiSearchPostUrl()}</span>
        </p>
        <form onSubmit={onSearch} className="mt-4 flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Example: livekit token setup"
            className="min-w-0 flex-1 rounded-xl border bg-[color:var(--app-bg)] px-4 py-2.5 text-sm outline-none focus:ring-2"
            style={{
              borderColor: '#2aa5ff',
              boxShadow: 'inset 0 0 0 1px rgba(77, 210, 255, 0.18)',
              ['--tw-ring-color']: '#4dd2ff',
            }}
          />
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl px-5 py-2.5 text-sm font-medium text-[color:var(--app-accent-contrast)] disabled:opacity-50"
            style={{ background: 'linear-gradient(180deg, rgb(var(--app-accent-rgb) / 0.92), rgb(var(--app-accent-rgb) / 0.78))' }}
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
        </form>
        {metaNote && <p className="mt-2 text-xs text-[color:var(--app-muted)]">{metaNote}</p>}
        {error && (
          <div className="mt-3">
            <RequestStateCard
              title={t('errorFriendly.title')}
              message={
                APP_CONFIG.enableAiMockFallback
                  ? `${friendlyErrorMessage(t, errorMeta || { message: error })} ${t('errorFriendly.showingDevFallback')}`
                  : friendlyErrorMessage(t, errorMeta || { message: error })
              }
              variant="error"
            />
          </div>
        )}
      </div>

      <ul className="space-y-3 overflow-y-auto">
        {loading && (
          <li>
            <RequestStateCard
              title="Searching AI index"
              message="Finding the closest chat and user matches for your query."
              variant="loading"
            />
          </li>
        )}
        {!loading && !error && results.length === 0 && (
          <li>
            <RequestStateCard
              title="No results yet"
              message="Run a search to see matching AI results here."
            />
          </li>
        )}
        {results.map((result) => (
          <li
            key={result.id}
            className="rounded-2xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-4 transition-shadow hover:shadow-md"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-[color:var(--app-accent)]/20 bg-[color:var(--app-accent)]/10 px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-[color:var(--app-text)]">
                    {result.kind}
                  </span>
                  <h2 className="min-w-0 truncate text-sm font-semibold">{result.title}</h2>
                </div>
                {result.subtitle && (
                  <p className="mt-1 text-xs text-[color:var(--app-muted)]">{result.subtitle}</p>
                )}
              </div>
              {typeof result.score === 'number' && (
                <span className="text-xs text-[color:var(--app-muted)]">
                  relevance {(result.score * 100).toFixed(0)}%
                </span>
              )}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[color:var(--app-muted)]">
              {result.snippet}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
