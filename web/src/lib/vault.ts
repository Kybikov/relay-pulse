// Browser-only API key & endpoint vault (never synced to server DB)
const VAULT_KEY = 'relaypulse-vault-v1'

export interface VaultEntry {
  domain: string
  baseUrl: string
  apiKey: string
  format: 'auto' | 'anthropic' | 'openai' | 'gemini'
  models?: string[]
  updatedAt: string
}

export function extractDomain(rawUrl: string): string {
  const clean = rawUrl.trim()
  if (!clean) return ''
  try {
    const withScheme = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`
    const u = new URL(withScheme)
    const parts = u.hostname.toLowerCase().split('.')
    if (parts.length <= 2) return u.hostname.toLowerCase()
    return parts.slice(-2).join('.')
  } catch {
    return clean.toLowerCase()
  }
}

export function readVault(): Record<string, VaultEntry> {
  try {
    const raw = localStorage.getItem(VAULT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function writeVault(map: Record<string, VaultEntry>) {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(map))
  } catch {
    // ignore quota errors
  }
}

export function getVaultEntry(domainOrUrl: string): VaultEntry | undefined {
  const dom = extractDomain(domainOrUrl)
  if (!dom) return undefined
  const map = readVault()
  return map[dom]
}

export function saveVaultEntry(entry: Omit<VaultEntry, 'domain' | 'updatedAt'> & { domain?: string }) {
  const dom = (entry.domain || extractDomain(entry.baseUrl)).toLowerCase()
  if (!dom || !entry.apiKey.trim()) return
  const map = readVault()
  map[dom] = {
    domain: dom,
    baseUrl: entry.baseUrl.trim(),
    apiKey: entry.apiKey.trim(),
    format: entry.format,
    models: entry.models?.length ? entry.models : map[dom]?.models,
    updatedAt: new Date().toISOString(),
  }
  writeVault(map)
}

export function removeVaultEntry(domainOrUrl: string) {
  const dom = extractDomain(domainOrUrl)
  const map = readVault()
  delete map[dom]
  writeVault(map)
}

export function listVaultEntries(): VaultEntry[] {
  return Object.values(readVault()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
