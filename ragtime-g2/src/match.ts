export interface WordDiff {
  expected: string[]
  heard: string[]
  missed: string[]
  extra: string[]
  matched: number
  score: number
}

export function normalizeSpeech(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function wordsOf(text: string): string[] {
  const n = normalizeSpeech(text)
  return n ? n.split(' ') : []
}

export function isLineRequest(text: string): boolean {
  const n = normalizeSpeech(text)
  return n === 'line' || n === 'a line' || n === 'line please'
}

export function scoreLine(expected: string, heard: string, threshold = 0.85): WordDiff & { correct: boolean } {
  const exp = wordsOf(expected)
  const got = wordsOf(heard)
  const used = new Array(got.length).fill(false)
  const missed: string[] = []
  let matched = 0

  for (const word of exp) {
    let best = -1
    let bestScore = 0
    for (let i = 0; i < got.length; i++) {
      if (used[i]) continue
      const sim = wordSimilarity(word, got[i])
      if (sim > bestScore) {
        bestScore = sim
        best = i
      }
    }
    if (best >= 0 && bestScore >= 0.8) {
      used[best] = true
      matched += 1
    } else {
      missed.push(word)
    }
  }

  const extra = got.filter((_, i) => !used[i])
  const score = exp.length === 0 ? (got.length === 0 ? 1 : 0) : matched / exp.length
  return {
    expected: exp,
    heard: got,
    missed,
    extra,
    matched,
    score,
    correct: score + 1e-9 >= threshold,
  }
}

export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1
  if (!a.length || !b.length) return 0
  const dist = levenshtein(a, b)
  return 1 - dist / Math.max(a.length, b.length)
}

function levenshtein(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  const dp = new Array(cols)
  for (let j = 0; j < cols; j++) dp[j] = j
  for (let i = 1; i < rows; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j < cols; j++) {
      const tmp = dp[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = tmp
    }
  }
  return dp[b.length]
}

export function formatScore(score: number): string {
  return `${Math.round(score * 100)}%`
}
