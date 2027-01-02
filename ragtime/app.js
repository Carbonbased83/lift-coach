const KEYS = {
  script: 'ragtime.phone.scriptText',
  settings: 'ragtime.phone.settings',
}

const SAMPLE = `PRACTICE SHOW - LEAD: CUES AND LINES

=== ACT ONE ===

#1 Porch Goodbye (p. 8)

Mother: "Will you write?"
Yes, I will. It is only a week.

Child: "Wait for me!"
Stay by the gate.
`

const state = {
  cards: [],
  index: 0,
  settings: { skipSung: false, hideCue: false, threshold: 0.85 },
  recognition: null,
  lineStep: 0,
}

function $(id) { return document.getElementById(id) }

function normalize(text) {
  return text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

function words(text) {
  const n = normalize(text)
  return n ? n.split(' ') : []
}

function isSung(text) {
  const letters = text.replace(/[^A-Za-z]/g, '')
  return letters.length > 0 && letters === letters.toUpperCase()
}

function parseScript(raw) {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n')
  const cards = []
  let scene = 'Scene'
  let cue = 'Your line'
  let sung = []
  let started = false
  const flushSung = () => {
    if (!sung.length) return
    cards.push({ scene, cue, line: sung.join('\n'), sung: true })
    sung = []
  }
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    if (/^===/.test(line)) { started = true; continue }
    if (/\(p\.\s*\d/i.test(line) && !/:\s*"/.test(line)) {
      flushSung(); started = true; scene = line.replace(/\s*\(p\.[^)]+\)\s*$/i, ''); cue = 'Your line'; continue
    }
    if (!started) continue
    const quoted = line.match(/^(.{1,80}?):\s*"([\s\S]*?)"\s*(?:\(([\s\S]*)\))?\s*$/)
    if (quoted) {
      flushSung()
      cue = quoted[3] ? `${quoted[1]}: "${quoted[2]}" (${quoted[3]})` : `${quoted[1]}: "${quoted[2]}"`
      continue
    }
    if (/^opens the scene\b/i.test(line) || /^as the\b/i.test(line) || /^\(.*\)$/.test(line)) {
      flushSung(); cue = line; continue
    }
    if (isSung(line)) { sung.push(line); continue }
    flushSung()
    cards.push({ scene, cue, line, sung: false })
  }
  flushSung()
  return cards
}

function saveScript(text) {
  localStorage.setItem(KEYS.script, text)
  state.cards = parseScript(text).filter(card => !state.settings.skipSung || !card.sung)
  state.index = 0
  $('info').textContent = state.cards.length ? `${state.cards.length} lines ready.` : 'No lines found.'
  showCard()
}

function showCard() {
  const card = state.cards[state.index]
  if (!card) {
    $('scene').textContent = 'Load a script'
    $('cue').textContent = ''
    $('line').textContent = ''
    return
  }
  $('scene').textContent = `${card.scene} · ${state.index + 1}/${state.cards.length}`
  $('cue').textContent = state.settings.hideCue ? 'Cue hidden' : card.cue
  $('line').textContent = ''
  $('feedback').textContent = ''
  state.lineStep = 0
}

function speak(text) {
  if (!('speechSynthesis' in window) || !text) return
  window.speechSynthesis.cancel()
  const utter = new SpeechSynthesisUtterance(text)
  utter.lang = 'en-US'
  window.speechSynthesis.speak(utter)
}

function score(expected, heard) {
  const exp = words(expected)
  const got = words(heard)
  const used = got.map(() => false)
  const missed = []
  let matched = 0
  for (const word of exp) {
    const i = got.findIndex((g, idx) => !used[idx] && g === word)
    if (i >= 0) { used[i] = true; matched++ }
    else missed.push(word)
  }
  const extra = got.filter((_, i) => !used[i])
  const value = exp.length ? matched / exp.length : 0
  return { value, missed, extra, correct: value >= state.settings.threshold }
}

function startListen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition
  if (!SR) {
    $('feedback').textContent = 'This browser cannot listen. Use Chrome on the phone, or type the line.'
    return
  }
  const rec = new SR()
  rec.lang = 'en-US'
  rec.interimResults = true
  rec.continuous = true
  rec.onresult = event => {
    let text = ''
    for (let i = 0; i < event.results.length; i++) text += event.results[i][0].transcript + ' '
    $('heard').textContent = text.trim()
    if (normalize(text) === 'line') giveLine()
  }
  rec.onerror = event => {
    if (event.error === 'not-allowed') $('feedback').textContent = 'Microphone permission was denied. Allow the mic, then try again.'
    else $('feedback').textContent = 'Listening stopped. Press Listen to try again.'
  }
  rec.onend = () => { $('listen').textContent = 'Listen' }
  try {
    rec.start()
    state.recognition = rec
    $('listen').textContent = 'Stop'
    $('feedback').textContent = 'Listening… say your line.'
  } catch {
    $('feedback').textContent = 'Could not start the microphone.'
  }
}

function stopListen() {
  try { state.recognition && state.recognition.stop() } catch { /* ignore */ }
  state.recognition = null
  $('listen').textContent = 'Listen'
}

function checkHeard() {
  const card = state.cards[state.index]
  if (!card) return
  stopListen()
  const heard = $('heard').textContent || $('typed').value
  const result = score(card.line, heard)
  if (result.correct) {
    $('feedback').textContent = `Yes. ${Math.round(result.value * 100)}%`
    $('line').textContent = ''
    setTimeout(() => { state.index++; showCard(); if (state.cards[state.index]) speak(state.cards[state.index].cue) }, 700)
  } else {
    $('line').textContent = card.line
    $('feedback').textContent = `Miss ${Math.round(result.value * 100)}%. Missed: ${result.missed.join(' ') || '—'} Extra: ${result.extra.join(' ') || '—'}`
  }
}

function giveLine() {
  const card = state.cards[state.index]
  if (!card) return
  state.lineStep++
  if (state.lineStep === 1) {
    const prompt = card.line.split(/\s+/).slice(0, 4).join(' ')
    $('line').textContent = prompt + ' …'
  } else {
    $('line').textContent = card.line
  }
}

function bind() {
  const saved = localStorage.getItem(KEYS.script)
  if (saved) saveScript(saved)
  $('file').onchange = async event => {
    const file = event.target.files[0]
    if (file) saveScript(await file.text())
  }
  $('savePaste').onclick = () => saveScript($('paste').value)
  $('practice').onclick = () => saveScript(SAMPLE)
  $('speak').onclick = () => { const card = state.cards[state.index]; if (card) speak(card.cue) }
  $('listen').onclick = () => { if (state.recognition) { stopListen(); checkHeard() } else startListen() }
  $('lineBtn').onclick = giveLine
  $('check').onclick = checkHeard
  $('next').onclick = () => { stopListen(); state.index = Math.min(state.cards.length - 1, state.index + 1); showCard() }
  $('back').onclick = () => { stopListen(); state.index = Math.max(0, state.index - 1); showCard() }
  $('skipSung').onchange = event => {
    state.settings.skipSung = event.target.checked
    const text = localStorage.getItem(KEYS.script)
    if (text) saveScript(text)
  }
  $('hideCue').onchange = event => { state.settings.hideCue = event.target.checked; showCard() }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { scope: './' })
}

bind()
