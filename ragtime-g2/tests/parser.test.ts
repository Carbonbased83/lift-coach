import { describe, expect, it } from 'vitest'
import { cardsForSelection, parseScript, promptWords } from '../src/parser'
import { SAMPLE_SCRIPT } from '../src/sample'

describe('parseScript invented sample', () => {
  const parsed = parseScript(SAMPLE_SCRIPT)

  it('finds both acts and four scenes', () => {
    expect(parsed.scenes.map(s => s.title)).toEqual([
      'Prologue - #1 Opening Number',
      '#2 Porch Goodbye',
      '#3 Train Song',
      '#4 Kitchen',
    ])
    expect(parsed.scenes.filter(s => s.act === 'Act One')).toHaveLength(3)
    expect(parsed.scenes.filter(s => s.act === 'Act Two')).toHaveLength(1)
  })

  it('counts cards per scene', () => {
    const counts = Object.fromEntries(parsed.scenes.map(s => [s.title, s.cards.length]))
    expect(counts['Prologue - #1 Opening Number']).toBe(3)
    expect(counts['#2 Porch Goodbye']).toBe(6)
    expect(counts['#3 Train Song']).toBe(4)
    expect(counts['#4 Kitchen']).toBe(3)
    expect(parsed.cards).toHaveLength(16)
  })

  it('marks all-caps lyric blocks as sung and joins them', () => {
    const sung = parsed.cards.filter(c => c.sung)
    expect(sung).toHaveLength(4)
    expect(sung[0].line).toBe('THE CURTAIN RISES, AND . . .')
    expect(sung[1].line.split('\n')).toEqual(['HOLD THE RAIL', 'AND WATCH THE TOWN', 'SLIDE AWAY.'])
    expect(parsed.cards.filter(c => !c.sung).every(c => /[a-z]/.test(c.line))).toBe(true)
  })

  it('keeps quoted speech cues, stage cues, and self-cues', () => {
    const porch = parsed.scenes[1].cards
    expect(porch[0].cueKind).toBe('stage')
    expect(porch[0].cueDisplay).toMatch(/^Opens the scene/)
    expect(porch[1].cueSpeaker).toBe('Mother')
    expect(porch[1].cueText).toBe('Will you write?')
    const continued = porch.find(c => c.line === 'I packed the spare key.')
    expect(continued?.cueKind).toBe('continue')
    const afterStage = porch.find(c => c.line === 'Keep the porch light on.')
    expect(afterStage?.cueKind).toBe('stage')
    expect(afterStage?.cueDisplay).toBe('(He checks the lock.)')
    const kitchen = parsed.scenes[3].cards
    expect(kitchen[0].cueDisplay).toContain('She sets the plates')
    expect(kitchen[2].cueSpeaker).toBe('Lead')
  })

  it('can skip sung cards and prompt the first words', () => {
    const spoken = cardsForSelection(parsed, { mode: 'all' }, true)
    expect(spoken.every(c => !c.sung)).toBe(true)
    expect(spoken.length).toBe(12)
    expect(promptWords('Yes, I will. It is only a week.', 4)).toBe('Yes, I will. It ...')
  })
})
