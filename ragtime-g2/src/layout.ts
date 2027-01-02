import { measureTextWrap } from '@evenrealities/pretext'

export const LINE_H = 27
export const BODY_INNER_W = 560
export const BODY_INNER_H = 162

export function wrapPages(text: string, width = BODY_INNER_W, height = BODY_INNER_H): string[] {
  const maxLines = Math.max(1, Math.floor(height / LINE_H))
  const paragraphs = text.split('\n').map(p => p.trim()).filter(Boolean)
  const pages: string[] = []
  let buf: string[] = []
  let used = 0

  const flush = () => {
    if (!buf.length) return
    pages.push(buf.join('\n'))
    buf = []
    used = 0
  }

  for (const para of paragraphs.length ? paragraphs : ['']) {
    const lines = Math.max(1, measureTextWrap(para || ' ', width).lineCount)
    if (lines > maxLines) {
      flush()
      for (const chunk of splitLong(para, width, maxLines)) pages.push(chunk)
      continue
    }
    if (used + lines > maxLines) flush()
    buf.push(para)
    used += lines
  }
  flush()
  return pages.length ? pages : ['']
}

function splitLong(text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const chunks: string[] = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (measureTextWrap(next, width).lineCount > maxLines && current) {
      chunks.push(current)
      current = word
    } else {
      current = next
    }
  }
  if (current) chunks.push(current)
  return chunks
}

export function clipLines(text: string, width: number, maxLines: number): string {
  const pages = wrapPages(text, width, maxLines * LINE_H)
  return pages[0] || ''
}
