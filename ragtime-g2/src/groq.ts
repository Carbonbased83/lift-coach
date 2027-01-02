const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'

export async function transcribeWav(wav: Blob, apiKey: string): Promise<string> {
  if (!apiKey.trim()) throw new Error('Add your Groq key on the phone first.')
  const body = new FormData()
  body.append('file', wav, 'line.wav')
  body.append('model', 'whisper-large-v3-turbo')
  body.append('language', 'en')
  body.append('response_format', 'json')
  body.append('temperature', '0')

  let response: Response
  try {
    response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      body,
    })
  } catch {
    throw new Error('Could not reach Groq. Check the phone network.')
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error('Groq rejected the key. Paste it again on the phone.')
  }
  if (response.status === 429) {
    throw new Error('Groq is busy. Wait a moment, then retry.')
  }
  if (!response.ok) {
    throw new Error(`Groq error ${response.status}. Retry, or check the key.`)
  }
  const data = await response.json() as { text?: string }
  return (data.text || '').trim()
}
