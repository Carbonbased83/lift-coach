import { describe, expect, it } from 'vitest'
import { isLineRequest, scoreLine } from '../src/match'

describe('scoreLine', () => {
  it('accepts a close reading around 85 percent', () => {
    const result = scoreLine(
      'Yes, I will. It is only a week.',
      'yes i will it is only a week',
    )
    expect(result.correct).toBe(true)
    expect(result.score).toBe(1)
  })

  it('flags missed and extra words', () => {
    const result = scoreLine(
      'Keep the porch light on.',
      'keep the porch lamp on tonight',
      0.85,
    )
    expect(result.correct).toBe(false)
    expect(result.missed).toContain('light')
    expect(result.extra).toEqual(expect.arrayContaining(['lamp', 'tonight']))
  })

  it('treats a lone line request as a prompt, not a reading', () => {
    expect(isLineRequest('Line!')).toBe(true)
    expect(isLineRequest('Keep the porch light on.')).toBe(false)
  })
})
