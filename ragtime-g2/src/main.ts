import {
  AudioInputSource,
  CreateStartUpPageContainer,
  OsEventTypeList,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { transcribeWav } from './groq'
import { clipLines, wrapPages } from './layout'
import { formatScore, isLineRequest, scoreLine } from './match'
import {
  cardsForSelection,
  parseScript,
  promptWords,
  type LineCard,
  type ParsedScript,
} from './parser'
import { SAMPLE_SCRIPT } from './sample'
import {
  loadGroqKey,
  loadScriptText,
  loadSelection,
  loadSettings,
  recordAttempt,
  saveGroqKey,
  saveScriptText,
  saveSelection,
  saveSettings,
  type Selection,
  type Settings,
} from './store'
import { concatPcm, pcmToWav, rms16 } from './wav'

type Screen =
  | 'boot'
  | 'needScript'
  | 'pick'
  | 'cue'
  | 'listen'
  | 'score'
  | 'miss'
  | 'ok'
  | 'line'
  | 'pause'
  | 'help'
  | 'done'
  | 'error'

const HEADER = { id: 1, name: 'header' }
const BODY = { id: 2, name: 'body' }
const FOOTER = { id: 3, name: 'footer' }

const bridgeReady = waitForEvenAppBridge()
let bridge: EvenAppBridge | null = null
let pageReady = false
let renderChain: Promise<void> = Promise.resolve()

let settings: Settings = loadSettings()
let selection: Selection = loadSelection()
let parsed: ParsedScript | null = null
let deck: LineCard[] = []
let index = 0
let cuePages: string[] = ['']
let cuePage = 0
let screen: Screen = 'boot'
let lineReveal: 0 | 1 | 2 = 0
let lastHeard = ''
let lastMissText = ''
let pausedFrom: Screen = 'cue'
let pickIndex = 0
let optionIndex = 0
let statusNote = ''

let listening = false
let pcmChunks: Uint8Array[] = []
let heardSpeech = false
let lastVoiceAt = 0
let listenStartedAt = 0
let silenceTimer: number | null = null
let micSource: AudioInputSource = AudioInputSource.Glasses

const OPTIONS = ['Resume', 'Skip sung lines', 'Speak cue aloud', 'Help', 'Stop']

function $(id: string): HTMLElement {
  const el = document.getElementById(id)
  if (!el) throw new Error(`missing #${id}`)
  return el
}

function setPhoneStatus(text: string, bad = false): void {
  const el = $('status')
  el.textContent = text
  el.className = bad ? 'bad' : 'ok'
}

function currentCard(): LineCard | null {
  return deck[index] || null
}

function speak(text: string): Promise<void> {
  return new Promise(resolve => {
    if (!settings.speakCue || !text.trim() || !('speechSynthesis' in window)) {
      resolve()
      return
    }
    try {
      window.speechSynthesis.cancel()
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = 'en-US'
      utter.rate = 1
      const done = () => resolve()
      utter.onend = done
      utter.onerror = done
      window.speechSynthesis.speak(utter)
      window.setTimeout(done, Math.min(12000, 800 + text.length * 60))
    } catch {
      resolve()
    }
  })
}

function stopSpeak(): void {
  try { window.speechSynthesis?.cancel() } catch { /* WebView may lack TTS */ }
}

async function upgrade(id: number, name: string, content: string, textColor?: number): Promise<void> {
  if (!bridge || !pageReady) return
  const clipped = content.slice(0, 1900)
  await bridge.textContainerUpgrade(new TextContainerUpgrade({
    containerID: id,
    containerName: name,
    content: clipped || ' ',
    ...(textColor !== undefined ? { textColor } : {}),
  }))
}

function queueRender(): void {
  renderChain = renderChain.then(() => paint()).catch(err => {
    console.error('paint failed', err)
  })
}

async function paint(): Promise<void> {
  const card = currentCard()
  let header = 'Ragtime Lines'
  let body = ' '
  let footer = 'Double press: exit'

  if (screen === 'boot') {
    body = 'Starting Ragtime Lines...'
  } else if (screen === 'needScript') {
    header = 'No script yet'
    body = 'On the phone, choose your .txt file or paste the script. Then press here.'
    footer = 'Press: check again'
  } else if (screen === 'pick') {
    const items = pickItems()
    header = 'Choose what to run'
    body = items.map((item, i) => `${i === pickIndex ? '>' : ' '} ${item.label}`).join('\n')
    footer = 'Swipe: move   Press: start'
  } else if (screen === 'help') {
    header = 'Controls'
    body = 'Press: next / listen\nSwipe up: Line?\nSwipe down: retry\nLong press: pause\nDouble press: back'
    footer = 'Double press: back'
  } else if (screen === 'pause') {
    header = 'Paused'
    body = OPTIONS.map((item, i) => {
      let label = item
      if (item === 'Skip sung lines') label = `Skip sung: ${settings.skipSung ? 'on' : 'off'}`
      if (item === 'Speak cue aloud') label = `Speak cue: ${settings.speakCue ? 'on' : 'off'}`
      return `${i === optionIndex ? '>' : ' '} ${label}`
    }).join('\n')
    footer = 'Swipe: move   Press: choose'
  } else if (screen === 'done') {
    header = 'Finished'
    body = 'That was the last line in this set.'
    footer = 'Press: run again   Double: exit'
  } else if (screen === 'error') {
    header = 'Could not continue'
    body = statusNote || 'Something went wrong.'
    footer = 'Swipe down: retry   Press: next'
  } else if (card) {
    header = clipLines(`${card.sceneTitle}  ${index + 1}/${deck.length}`, 560, 2)
    if (screen === 'cue') {
      const cue = settings.hideCue ? 'Cue hidden. Listen, then say your line.' : cuePages[cuePage]
      const pageTag = cuePages.length > 1 ? `  ${cuePage + 1}/${cuePages.length}` : ''
      body = cue
      footer = cuePage < cuePages.length - 1
        ? `Press: more of the cue${pageTag}`
        : `Press: listen${pageTag}   Up: Line?`
    } else if (screen === 'listen') {
      body = 'Listening...\nSay your line.\nSay "line" if you need a prompt.'
      footer = 'Press: done   Up: Line?   Down: retry'
    } else if (screen === 'score') {
      body = 'Checking your line...'
      footer = 'Please wait'
    } else if (screen === 'ok') {
      body = `Yes. ${formatScore(1)}\n${statusNote}`
      footer = 'Next line...'
    } else if (screen === 'miss') {
      body = lastMissText
      footer = 'Down: retry   Press: next   Up: Line?'
    } else if (screen === 'line') {
      body = lineReveal >= 2 ? card.line : promptWords(card.line, 4)
      footer = lineReveal >= 2 ? 'Full line. Down: retry' : 'Swipe up again: full line'
    }
  }

  await upgrade(HEADER.id, HEADER.name, header, 2)
  await upgrade(BODY.id, BODY.name, body, 4)
  await upgrade(FOOTER.id, FOOTER.name, footer, 2)
  mirrorPhone()
}

function mirrorPhone(): void {
  const card = currentCard()
  const info = $('scriptInfo')
  if (!parsed) info.textContent = 'No script loaded yet.'
  else info.textContent = `${parsed.scenes.length} scenes, ${parsed.cards.length} lines loaded on this phone.`
  if (card) setPhoneStatus(`${card.sceneTitle} · line ${index + 1} of ${deck.length} · ${screen}`)
}

function pickItems(): { label: string; selection: Selection }[] {
  if (!parsed) return []
  const items: { label: string; selection: Selection }[] = [
    { label: 'All scenes', selection: { mode: 'all' } },
  ]
  const acts = [...new Set(parsed.scenes.map(s => s.act))]
  for (const act of acts) items.push({ label: act, selection: { mode: 'act', act } })
  for (const scene of parsed.scenes) {
    items.push({ label: scene.title, selection: { mode: 'scene', sceneId: scene.id } })
  }
  return items
}

function rebuildDeck(): void {
  if (!parsed) {
    deck = []
    return
  }
  deck = cardsForSelection(parsed, selection, settings.skipSung)
  if (index >= deck.length) index = 0
}

function loadFromText(text: string, note: string): void {
  const next = parseScript(text)
  if (!next.cards.length) {
    setPhoneStatus('That text did not look like a cue-and-line script.', true)
    return
  }
  saveScriptText(text)
  parsed = next
  rebuildDeck()
  fillSceneSelect()
  setPhoneStatus(note)
  screen = 'pick'
  pickIndex = 0
  queueRender()
}

function fillSceneSelect(): void {
  const select = $('scene') as HTMLSelectElement
  select.innerHTML = ''
  for (const item of pickItems()) {
    const opt = document.createElement('option')
    opt.value = JSON.stringify(item.selection)
    opt.textContent = item.label
    select.appendChild(opt)
  }
}

function showCue(autoListen: boolean): void {
  const card = currentCard()
  if (!card) {
    screen = deck.length ? 'done' : 'needScript'
    queueRender()
    return
  }
  lineReveal = 0
  const cueText = settings.hideCue
    ? 'Cue hidden.'
    : `${card.cueDisplay}`
  cuePages = wrapPages(cueText)
  cuePage = 0
  screen = 'cue'
  queueRender()
  if (!autoListen) return
  void beginTurn()
}

async function beginTurn(): Promise<void> {
  const card = currentCard()
  if (!card) return
  const spoken = card.cueKind === 'stage'
    ? card.cueText
    : `${card.cueSpeaker ? card.cueSpeaker + '. ' : ''}${card.cueText}`
  await speak(spoken)
  if (screen !== 'cue') return
  if (cuePage < cuePages.length - 1) return
  await startListening()
}

async function startListening(): Promise<void> {
  if (!bridge) {
    screen = 'error'
    statusNote = 'Glasses bridge is not ready. Open this from the Even app.'
    queueRender()
    return
  }
  if (!loadGroqKey()) {
    screen = 'error'
    statusNote = 'Add your Groq key on the phone, then retry.'
    queueRender()
    return
  }
  stopSpeak()
  pcmChunks = []
  heardSpeech = false
  lastVoiceAt = Date.now()
  listenStartedAt = Date.now()
  screen = 'listen'
  queueRender()
  try {
    let opened = await bridge.audioControl(true, AudioInputSource.Glasses)
    micSource = AudioInputSource.Glasses
    if (!opened) {
      opened = await bridge.audioControl(true, AudioInputSource.Phone)
      micSource = AudioInputSource.Phone
    }
    if (!opened) {
      screen = 'error'
      statusNote = 'Microphone did not start. Allow the glasses mic, then retry.'
      queueRender()
      return
    }
    listening = true
    armSilenceWatch()
  } catch {
    screen = 'error'
    statusNote = 'Microphone permission was denied. Allow the mic in the Even app.'
    queueRender()
  }
}

function armSilenceWatch(): void {
  if (silenceTimer !== null) window.clearInterval(silenceTimer)
  silenceTimer = window.setInterval(() => {
    if (!listening) return
    const now = Date.now()
    const longSung = currentCard()?.sung
    const maxMs = longSung ? 22000 : 14000
    if (now - listenStartedAt > maxMs) {
      void finishListening()
      return
    }
    if (heardSpeech && now - lastVoiceAt > settings.silenceMs) {
      void finishListening()
    }
  }, 200)
}

async function stopMic(): Promise<void> {
  listening = false
  if (silenceTimer !== null) {
    window.clearInterval(silenceTimer)
    silenceTimer = null
  }
  try { await bridge?.audioControl(false) } catch { /* ignore */ }
}

async function finishListening(forcedText?: string): Promise<void> {
  if (screen !== 'listen' && !forcedText) return
  await stopMic()
  const card = currentCard()
  if (!card) return
  screen = 'score'
  queueRender()

  let heard = forcedText ?? ''
  if (!forcedText) {
    const pcm = concatPcm(pcmChunks)
    if (pcm.byteLength < 3200) {
      screen = 'miss'
      lastMissText = 'No speech heard.\nSwipe down to retry.'
      queueRender()
      return
    }
    try {
      heard = await transcribeWav(pcmToWav(pcm), loadGroqKey())
    } catch (err) {
      screen = 'error'
      statusNote = err instanceof Error ? err.message : 'Could not check the line.'
      queueRender()
      return
    }
  }

  lastHeard = heard
  if (isLineRequest(heard)) {
    showLinePrompt()
    return
  }
  applyScore(card, heard)
}

function applyScore(card: LineCard, heard: string): void {
  const result = scoreLine(card.line, heard, settings.threshold)
  recordAttempt(card.id, result.score, !result.correct)
  if (result.correct) {
    screen = 'ok'
    statusNote = formatScore(result.score)
    queueRender()
    window.setTimeout(() => {
      if (screen === 'ok') goNext()
    }, 900)
    return
  }
  const missed = result.missed.slice(0, 8).join(' ')
  const extra = result.extra.slice(0, 6).join(' ')
  lastMissText = [
    `Miss ${formatScore(result.score)}`,
    missed ? `Missed: ${missed}` : '',
    extra ? `Changed: ${extra}` : '',
    heard ? `Heard: ${heard}` : 'Heard: (nothing)',
  ].filter(Boolean).join('\n')
  screen = 'miss'
  queueRender()
}

function showLinePrompt(): void {
  void stopMic()
  stopSpeak()
  if (lineReveal < 2) lineReveal = (lineReveal + 1) as 1 | 2
  screen = 'line'
  queueRender()
}

function goNext(): void {
  void stopMic()
  stopSpeak()
  if (index + 1 >= deck.length) {
    screen = 'done'
    queueRender()
    return
  }
  index += 1
  showCue(true)
}

function retry(): void {
  void stopMic()
  stopSpeak()
  showCue(true)
}

function goBack(): void {
  if (screen === 'help' || screen === 'pause' || screen === 'line' || screen === 'pick') {
    if (screen === 'pause') screen = pausedFrom === 'listen' ? 'cue' : pausedFrom
    else if (screen === 'line') screen = 'cue'
    else if (screen === 'help') screen = pausedFrom
    else screen = parsed ? 'pick' : 'needScript'
    if (screen === 'cue') showCue(false)
    else queueRender()
    return
  }
  bridge?.shutDownPageContainer(1)
}

function onPress(): void {
  if (screen === 'needScript') {
    const text = loadScriptText()
    if (text) loadFromText(text, 'Script loaded.')
    else queueRender()
    return
  }
  if (screen === 'pick') {
    const item = pickItems()[pickIndex]
    if (!item) return
    selection = item.selection
    saveSelection(selection)
    rebuildDeck()
    index = 0
    showCue(true)
    return
  }
  if (screen === 'help') {
    screen = pausedFrom
    queueRender()
    return
  }
  if (screen === 'pause') {
    const choice = OPTIONS[optionIndex]
    if (choice === 'Resume') {
      screen = 'cue'
      showCue(true)
    } else if (choice === 'Skip sung lines') {
      settings.skipSung = !settings.skipSung
      saveSettings(settings)
      rebuildDeck()
      queueRender()
    } else if (choice === 'Speak cue aloud') {
      settings.speakCue = !settings.speakCue
      saveSettings(settings)
      queueRender()
    } else if (choice === 'Help') {
      pausedFrom = 'pause'
      screen = 'help'
      queueRender()
    } else if (choice === 'Stop') {
      void stopMic()
      screen = 'pick'
      queueRender()
    }
    return
  }
  if (screen === 'cue') {
    if (cuePage < cuePages.length - 1) {
      cuePage += 1
      queueRender()
      return
    }
    void startListening()
    return
  }
  if (screen === 'listen') {
    void finishListening()
    return
  }
  if (screen === 'miss' || screen === 'error' || screen === 'line') {
    goNext()
    return
  }
  if (screen === 'done') {
    index = 0
    showCue(true)
  }
}

function onSwipeUp(): void {
  if (screen === 'pick') {
    pickIndex = Math.max(0, pickIndex - 1)
    queueRender()
    return
  }
  if (screen === 'pause') {
    optionIndex = Math.max(0, optionIndex - 1)
    queueRender()
    return
  }
  if (screen === 'cue' || screen === 'listen' || screen === 'miss' || screen === 'line' || screen === 'error') {
    showLinePrompt()
  }
}

function onSwipeDown(): void {
  if (screen === 'pick') {
    pickIndex = Math.min(pickItems().length - 1, pickIndex + 1)
    queueRender()
    return
  }
  if (screen === 'pause') {
    optionIndex = Math.min(OPTIONS.length - 1, optionIndex + 1)
    queueRender()
    return
  }
  if (screen === 'cue' || screen === 'listen' || screen === 'miss' || screen === 'line' || screen === 'error' || screen === 'ok') {
    retry()
  }
}

function onLongPress(): void {
  if (screen === 'pause') return
  void stopMic()
  stopSpeak()
  pausedFrom = screen
  optionIndex = 0
  screen = 'pause'
  queueRender()
}

function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

function handleEvent(event: {
  audioEvent?: { audioPcm?: Uint8Array; source?: AudioInputSource }
  sysEvent?: { eventType?: OsEventTypeList }
  textEvent?: { eventType?: OsEventTypeList }
}): void {
  const pcm = event.audioEvent?.audioPcm
  if (pcm && listening) {
    const copy = pcm instanceof Uint8Array ? pcm : new Uint8Array(pcm as ArrayBuffer)
    pcmChunks.push(copy)
    if (rms16(copy) > 0.02) {
      heardSpeech = true
      lastVoiceAt = Date.now()
    }
    return
  }

  const sysType = eventTypeOf(event.sysEvent)
  const textType = eventTypeOf(event.textEvent)

  if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    goBack()
    return
  }
  if (sysType === OsEventTypeList.LONG_PRESS_EVENT) {
    onLongPress()
    return
  }
  if (textType === OsEventTypeList.SCROLL_TOP_EVENT || sysType === OsEventTypeList.SCROLL_TOP_EVENT) {
    onSwipeUp()
    return
  }
  if (textType === OsEventTypeList.SCROLL_BOTTOM_EVENT || sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
    onSwipeDown()
    return
  }
  if (sysType === OsEventTypeList.CLICK_EVENT) {
    onPress()
  }
}

async function createPage(): Promise<void> {
  if (!bridge) return
  const header = new TextContainerProperty({
    xPosition: 0, yPosition: 0, width: 576, height: 54,
    paddingLength: 4, containerID: HEADER.id, containerName: HEADER.name,
    content: 'Ragtime Lines', textColor: 2, isEventCapture: 0,
  })
  const body = new TextContainerProperty({
    xPosition: 0, yPosition: 54, width: 576, height: 180,
    paddingLength: 4, containerID: BODY.id, containerName: BODY.name,
    content: 'Starting Ragtime Lines...', textColor: 4, isEventCapture: 1,
  })
  const footer = new TextContainerProperty({
    xPosition: 0, yPosition: 234, width: 576, height: 54,
    paddingLength: 4, containerID: FOOTER.id, containerName: FOOTER.name,
    content: 'Loading', textColor: 2, isEventCapture: 0,
  })
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({
    containerTotalNum: 3,
    textObject: [header, body, footer],
  }))
  if (result !== 0) {
    console.error('createStartUpPageContainer failed', result)
    setPhoneStatus('Glasses display failed to start.', true)
    return
  }
  pageReady = true
}

function bindPhoneUi(): void {
  const settingsNow = loadSettings()
  ;($('speakCue') as HTMLInputElement).checked = settingsNow.speakCue
  ;($('skipSung') as HTMLInputElement).checked = settingsNow.skipSung
  ;($('hideCue') as HTMLInputElement).checked = settingsNow.hideCue
  ;($('threshold') as HTMLInputElement).value = String(Math.round(settingsNow.threshold * 100))
  if (loadGroqKey()) ($('groq') as HTMLInputElement).placeholder = 'Key saved on this phone'

  $('file').addEventListener('change', async event => {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    const text = await file.text()
    loadFromText(text, `Loaded ${file.name} on this phone.`)
  })
  $('savePaste').addEventListener('click', () => {
    const text = ($('paste') as HTMLTextAreaElement).value
    loadFromText(text, 'Pasted script saved on this phone.')
  })
  $('practice').addEventListener('click', () => {
    loadFromText(SAMPLE_SCRIPT, 'Practice script loaded. This is invented sample text.')
  })
  $('saveKey').addEventListener('click', () => {
    saveGroqKey(($('groq') as HTMLInputElement).value)
    ;($('groq') as HTMLInputElement).value = ''
    setPhoneStatus(loadGroqKey() ? 'Groq key saved on this phone.' : 'Groq key cleared.')
  })
  $('apply').addEventListener('click', () => {
    settings = {
      ...settings,
      speakCue: ($('speakCue') as HTMLInputElement).checked,
      skipSung: ($('skipSung') as HTMLInputElement).checked,
      hideCue: ($('hideCue') as HTMLInputElement).checked,
      threshold: Math.min(1, Math.max(0.5, Number(($('threshold') as HTMLInputElement).value) / 100 || 0.85)),
    }
    saveSettings(settings)
    const raw = ($('scene') as HTMLSelectElement).value
    if (raw) selection = JSON.parse(raw)
    saveSelection(selection)
    rebuildDeck()
    setPhoneStatus('Settings saved.')
    queueRender()
  })
  $('start').addEventListener('click', () => {
    if (!parsed) {
      setPhoneStatus('Load a script first.', true)
      return
    }
    rebuildDeck()
    index = 0
    showCue(true)
  })
  $('scoreTyped').addEventListener('click', () => {
    const card = currentCard()
    if (!card) {
      setPhoneStatus('Start a line first.', true)
      return
    }
    const typed = ($('typed') as HTMLInputElement).value
    applyScore(card, typed)
  })
}

function applyQueryDemo(): void {
  const q = new URLSearchParams(location.search)
  if (q.get('practice') === '1') {
    saveScriptText(SAMPLE_SCRIPT)
  }
  const shot = q.get('shot')
  if (!shot) return
  parsed = parseScript(loadScriptText() || SAMPLE_SCRIPT)
  rebuildDeck()
  const spokenAt = deck.findIndex(card => !card.sung && /will you write/i.test(card.cueText))
  index = spokenAt >= 0 ? spokenAt : 0
  const card = currentCard()
  if (!card) return
  if (shot === 'cue') {
    showCue(false)
  } else if (shot === 'line') {
    lineReveal = 2
    screen = 'line'
    queueRender()
  } else if (shot === 'miss') {
    applyScore(card, 'yes i will it is only a month')
  }
}

async function boot(): Promise<void> {
  bindPhoneUi()
  const stored = loadScriptText()
  if (stored) {
    parsed = parseScript(stored)
    rebuildDeck()
    fillSceneSelect()
  }

  try {
    bridge = await Promise.race([
      bridgeReady,
      new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('bridge timeout')), 4000)),
    ])
  } catch {
    setPhoneStatus('Phone page ready. Open this from the Even app to use the glasses.', true)
    return
  }

  await createPage()
  bridge.onEvenHubEvent(handleEvent)

  applyQueryDemo()
  if (new URLSearchParams(location.search).get('shot')) {
    console.log('[ragtime-lines] ready')
    return
  }

  if (!parsed?.cards.length) screen = 'needScript'
  else screen = 'pick'
  queueRender()
  console.log('[ragtime-lines] ready')
  setPhoneStatus(parsed ? 'Script is on this phone. Start on the glasses, or press Start.' : 'Load your script file to begin.')
}

void boot()
