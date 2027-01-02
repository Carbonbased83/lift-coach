export type CueKind = 'speech' | 'stage' | 'continue'

export interface LineCard {
  id: string
  act: string
  sceneId: string
  sceneTitle: string
  cueKind: CueKind
  cueSpeaker: string
  cueText: string
  cueDisplay: string
  line: string
  sung: boolean
}

export interface SceneInfo {
  id: string
  act: string
  title: string
  cards: LineCard[]
}

export interface ParsedScript {
  scenes: SceneInfo[]
  cards: LineCard[]
}

const ACT_RE = /^===\s*ACT\s+(.+?)\s*===$/i
const SCENE_RE = /\(p\.\s*\d/i
const QUOTED_CUE_RE = /^(.{1,80}?):\s*"([\s\S]*?)"\s*(?:\(([\s\S]*)\))?\s*$/
const PAGE_IN_TITLE_RE = /\s*\(p\.\s*[^)]+\)\s*$/i

export function isSungLine(text: string): boolean {
  const letters = text.replace(/[^A-Za-z]/g, '')
  return letters.length > 0 && letters === letters.toUpperCase()
}

export function parseScript(raw: string): ParsedScript {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const scenes: SceneInfo[] = []
  let act = 'Act One'
  let scene: SceneInfo | null = null
  let pendingCue: { kind: CueKind; speaker: string; text: string; display: string } | null = null
  let sungBuf: string[] = []
  let lastLine = ''
  let started = false
  let cardSeq = 0

  const ensureScene = () => {
    if (scene) return scene
    scene = {
      id: `scene-${scenes.length + 1}`,
      act,
      title: 'Untitled scene',
      cards: [],
    }
    scenes.push(scene)
    return scene
  }

  const flushSung = () => {
    if (!sungBuf.length) return
    const text = sungBuf.join('\n')
    sungBuf = []
    pushCard(text, true)
  }

  const pushCard = (line: string, sung: boolean) => {
    const sc = ensureScene()
    const cue = pendingCue ?? (lastLine
      ? { kind: 'continue' as const, speaker: '', text: lastLine, display: 'Continue' }
      : { kind: 'stage' as const, speaker: '', text: 'Your line', display: 'Your line' })
    cardSeq += 1
    const card: LineCard = {
      id: `${sc.id}-${cardSeq}`,
      act: sc.act,
      sceneId: sc.id,
      sceneTitle: sc.title,
      cueKind: cue.kind,
      cueSpeaker: cue.speaker,
      cueText: cue.text,
      cueDisplay: cue.display,
      line: line.trim(),
      sung,
    }
    sc.cards.push(card)
    lastLine = line.trim()
    pendingCue = null
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const actMatch = line.match(ACT_RE)
    if (actMatch) {
      flushSung()
      started = true
      act = normalizeAct(actMatch[1])
      scene = null
      pendingCue = null
      lastLine = ''
      continue
    }

    if (isSceneHeader(line)) {
      flushSung()
      started = true
      scene = {
        id: `scene-${scenes.length + 1}`,
        act,
        title: line.replace(PAGE_IN_TITLE_RE, '').trim(),
        cards: [],
      }
      scenes.push(scene)
      pendingCue = null
      lastLine = ''
      continue
    }

    if (!started) continue

    const quoted = line.match(QUOTED_CUE_RE)
    if (quoted) {
      flushSung()
      const speaker = quoted[1].trim()
      const spoken = quoted[2].trim()
      const stage = (quoted[3] || '').trim()
      const display = stage ? `${speaker}: "${spoken}" (${stage})` : `${speaker}: "${spoken}"`
      pendingCue = { kind: 'speech', speaker, text: spoken, display }
      continue
    }

    if (isStageLine(line)) {
      flushSung()
      pendingCue = { kind: 'stage', speaker: '', text: stripStage(line), display: line }
      continue
    }

    if (isSungLine(line)) {
      sungBuf.push(line)
      continue
    }

    flushSung()
    pushCard(line, false)
  }
  flushSung()

  const cards = scenes.flatMap(s => s.cards)
  return { scenes: scenes.filter(s => s.cards.length > 0), cards }
}

function normalizeAct(label: string): string {
  const t = label.trim().toUpperCase()
  if (t === 'ONE' || t === '1') return 'Act One'
  if (t === 'TWO' || t === '2') return 'Act Two'
  return `Act ${label.trim()}`
}

function isSceneHeader(line: string): boolean {
  if (!SCENE_RE.test(line)) return false
  return /#\d/.test(line) || /^prologue\b/i.test(line)
}

function isStageLine(line: string): boolean {
  if (/^opens the scene\b/i.test(line)) return true
  if (/^as the\b/i.test(line)) return true
  if (/^\(.*\)$/.test(line)) return true
  return false
}

function stripStage(line: string): string {
  return line.replace(/^\(/, '').replace(/\)$/, '').trim()
}

export function cardsForSelection(
  parsed: ParsedScript,
  selection: { mode: 'all' | 'act' | 'scene'; act?: string; sceneId?: string },
  skipSung: boolean,
): LineCard[] {
  let cards = parsed.cards
  if (selection.mode === 'act' && selection.act) cards = cards.filter(c => c.act === selection.act)
  if (selection.mode === 'scene' && selection.sceneId) cards = cards.filter(c => c.sceneId === selection.sceneId)
  if (skipSung) cards = cards.filter(c => !c.sung)
  return cards
}

export function promptWords(line: string, count = 4): string {
  const words = line.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  if (words.length <= count) return words.join(' ')
  return `${words.slice(0, count).join(' ')} ...`
}
