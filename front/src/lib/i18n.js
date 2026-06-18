import { useCallback, useMemo } from 'react'
import en from '../locales/en.json'
import mn from '../locales/mn.json'
import { useLanguageStore } from '../stores/languageStore'

const catalogs = { en, mn }

function getLeafString(obj, path) {
  if (!obj || !path) return undefined
  const parts = path.split('.')
  let cur = obj
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = cur[p]
  }
  return typeof cur === 'string' ? cur : undefined
}

/**
 * @param {'mn'|'en'} lang
 * @param {string} key dot path, жишээ нь `calls.preparing`
 * @param {Record<string, string | number>} [vars]
 */
export function translate(lang, key, vars = {}) {
  const code = lang === 'mn' ? 'mn' : 'en'
  let s = getLeafString(catalogs[code], key) ?? getLeafString(catalogs.en, key) ?? key
  if (typeof s !== 'string') s = String(s)
  return s.replace(/\{\{(\w+)\}\}/g, (_, name) => (vars[name] != null ? String(vars[name]) : ''))
}

/** Zustand store / auth алдаанаас UI-гүйгээр */
export function tSync(key, vars) {
  const lang = useLanguageStore.getState().language
  return translate(lang, key, vars)
}

export function resolveLocaleTag(lang) {
  return lang === 'mn' ? 'mn-MN' : 'en-US'
}

export function useTranslation() {
  const language = useLanguageStore((s) => s.language)
  const localeTag = useMemo(() => resolveLocaleTag(language), [language])
  const t = useCallback((key, vars) => translate(language, key, vars), [language])
  return { t, language, localeTag }
}

/**
 * API-аас ирсэн `code` байвал `errorFriendly.<CODE>`; үгүй бол `message` эсвэл generic.
 * @param {(key: string, vars?: Record<string, string | number>) => string} t
 * @param {{ code?: string, message?: string } | null | undefined} meta
 */
export function friendlyErrorMessage(t, meta) {
  const code = meta?.code && String(meta.code).trim()
  if (code) {
    const key = `errorFriendly.${code}`
    const tr = t(key)
    if (tr !== key) return tr
  }
  const raw = typeof meta?.message === 'string' ? meta.message.trim() : ''
  if (raw) return raw
  return t('errorFriendly.generic')
}
