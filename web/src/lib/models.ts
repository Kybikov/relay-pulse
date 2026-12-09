export interface ModelFamily {
  family: string
  models: string[]
}

export function classifyModelFamily(id: string): string {
  const m = id.toLowerCase()
  if (m.includes('claude')) return 'Claude'
  if (m.includes('gpt') || /^o[134](-|$)/.test(m) || m.includes('chatgpt')) return 'OpenAI'
  if (m.includes('gemini')) return 'Gemini'
  if (m.includes('grok')) return 'Grok (xAI)'
  if (m.includes('deepseek')) return 'DeepSeek'
  if (m.includes('qwen') || m.includes('llama') || m.includes('mistral')) return 'Open Weights'
  return 'Інші'
}

export function groupModelsByFamily(models: string[]): ModelFamily[] {
  const order = ['Claude', 'OpenAI', 'Gemini', 'Grok (xAI)', 'DeepSeek', 'Open Weights', 'Інші']
  const buckets: Record<string, string[]> = {}
  for (const m of models) {
    const fam = classifyModelFamily(m)
    if (!buckets[fam]) buckets[fam] = []
    buckets[fam].push(m)
  }
  return order
    .filter((fam) => buckets[fam]?.length)
    .map((fam) => ({ family: fam, models: buckets[fam] }))
}
