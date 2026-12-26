import { lang, t } from './i18n'

export type Result = {
  blob: Blob
  name: string
  note?: string
  before?: number
  after?: number
}

export type Box = { page: number; x: number; y: number; w: number; h: number }

export type Progress = { stage: 'Uploading' | 'Processing' | 'Fetching the result'; part: number }

// How much of the bar each stage takes up.
const UPLOAD = 0.25
const WORK = 0.95

/** XHR rather than fetch, because only XHR reports upload progress. */
export function runTool(id: string, files: File[], options: object, onProgress: (p: Progress) => void, signal: AbortSignal) {
  return new Promise<Result>((resolve, reject) => {
    const job = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    const body = new FormData()
    for (const file of files) body.append('files', file, file.name)
    body.append('options', JSON.stringify(options))
    body.append('job', job)

    let poll = 0
    let reached = 0
    const show = (stage: Progress['stage'], part: number) => {
      reached = Math.max(reached, part)
      onProgress({ stage, part: reached })
    }
    const uploaded = () => {
      if (poll) return
      show('Processing', UPLOAD)
      poll = setInterval(async () => {
        try {
          const { part } = await (await fetch(`/api/progress/${job}`)).json()
          if (poll && part !== null) show('Processing', UPLOAD + part * (WORK - UPLOAD))
        } catch {
          // The job itself reports a lost connection.
        }
      }, 300)
    }
    const stop = () => {
      clearInterval(poll)
      poll = 0
    }

    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/tools/${id}`)
    xhr.setRequestHeader('X-Lang', lang)
    xhr.responseType = 'blob'
    xhr.upload.onprogress = (e) => e.lengthComputable && show('Uploading', (e.loaded / e.total) * UPLOAD)
    xhr.upload.onload = uploaded
    xhr.onprogress = (e) => {
      if (xhr.status !== 200) return
      stop()
      show('Fetching the result', WORK + (e.lengthComputable ? (e.loaded / e.total) * (1 - WORK) : 0))
    }
    xhr.onloadend = stop
    xhr.onerror = () => reject(new Error(t('The server can’t be reached. Check that it is running, then try again.')))
    xhr.onload = async () => {
      if (xhr.status === 200) {
        const meta = JSON.parse(decodeURIComponent(xhr.getResponseHeader('X-Result') ?? '%7B%7D'))
        resolve({ name: 'result', ...meta, blob: xhr.response })
      } else {
        reject(new Error(message(await xhr.response.text())))
      }
    }
    signal.addEventListener('abort', () => xhr.abort())
    xhr.send(body)
  })
}

export async function findText(file: File, term: string): Promise<Box[]> {
  const body = new FormData()
  body.append('file', file, file.name)
  body.append('term', term)
  const response = await fetch('/api/find', { method: 'POST', body, headers: { 'X-Lang': lang } })
  if (!response.ok) throw new Error(message(await response.text()))
  return (await response.json()).hits
}

function message(text: string) {
  try {
    const { detail } = JSON.parse(text)
    if (typeof detail === 'string') return detail
  } catch {
    // Not JSON, so it came from a proxy or a crash.
  }
  return t('The server could not finish this. Try again in a moment.')
}

export function size(bytes: number) {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1e6) return `${Math.round(bytes / 1e3)} KB`
  return `${(bytes / 1e6).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
}
