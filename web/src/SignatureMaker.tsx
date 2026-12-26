import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { t, type Text } from './i18n'

export type Signature = { file: File; url: string; ratio: number }

const INKS = [['Black', '#161616'], ['Blue', '#1a3fa8']] as const
const HANDS = [['Caveat', 600], ['Homemade Apple', 400]] as const
type Mode = 'Draw' | 'Type' | 'Upload'

/** Cuts away empty space, so the box on the page is the size of the ink. */
async function finish(source: HTMLCanvasElement): Promise<Signature | null> {
  const { width, height } = source
  const { data } = source.getContext('2d')!.getImageData(0, 0, width, height)
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 8) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < 0) return null
  const out = document.createElement('canvas')
  out.width = right - left + 1
  out.height = bottom - top + 1
  out.getContext('2d')!.drawImage(source, -left, -top)
  const blob = await new Promise<Blob>((done) => out.toBlob((b) => done(b!), 'image/png'))
  const file = new File([blob], 'signature.png', { type: 'image/png' })
  return { file, url: URL.createObjectURL(blob), ratio: out.width / out.height }
}

export function SignatureMaker({ onDone }: { onDone: (s: Signature) => void }) {
  const [mode, setMode] = useState<Mode>('Draw')
  const [ink, setInk] = useState<string>(INKS[0][1])
  const [name, setName] = useState('')
  const [hand, setHand] = useState(0)
  const [error, setError] = useState('')
  const pad = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<[number, number][][]>([])
  const active = useRef(false)

  const paint = () => {
    const canvas = pad.current
    if (!canvas) return
    const pen = canvas.getContext('2d')!
    pen.clearRect(0, 0, canvas.width, canvas.height)
    pen.strokeStyle = pen.fillStyle = ink
    pen.lineWidth = 7
    pen.lineCap = pen.lineJoin = 'round'
    for (const points of strokes.current) {
      pen.beginPath()
      pen.moveTo(...points[0])
      if (points.length === 1) pen.lineTo(...points[0])
      for (let i = 1; i < points.length; i++) {
        const [px, py] = points[i - 1]
        const [x, y] = points[i]
        pen.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2)
      }
      pen.stroke()
    }
  }
  useEffect(paint, [ink, mode])

  const point = (e: PointerEvent): [number, number] => {
    const r = pad.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * 1200, ((e.clientY - r.top) / r.height) * 480]
  }

  const use = async (canvas: HTMLCanvasElement, empty: Text) => {
    const signature = await finish(canvas)
    signature ? onDone(signature) : setError(t(empty))
  }

  const useTyped = async () => {
    const [family, weight] = HANDS[hand]
    const font = `${weight} 160px "${family}"`
    await document.fonts.load(font, name)
    const canvas = document.createElement('canvas')
    const pen = canvas.getContext('2d')!
    pen.font = font
    canvas.width = Math.min(pen.measureText(name).width + 200, 6000)
    canvas.height = 480
    pen.font = font
    pen.fillStyle = ink
    pen.fillText(name, 100, 280)
    use(canvas, 'Type your name first.')
  }

  const useUpload = async (file: File | undefined) => {
    if (!file) return
    try {
      const image = await createImageBitmap(file)
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      use(canvas, 'That image is empty.')
    } catch {
      setError(t('That image can’t be opened. Use a PNG or JPG.'))
    }
  }

  return (
    <div className="maker">
      <div className="tabs" role="group" aria-label={t('How to sign')}>
        {(['Draw', 'Type', 'Upload'] as Mode[]).map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => { setMode(m); setError(''); strokes.current = [] }}>{t(m)}</button>
        ))}
      </div>

      {mode === 'Draw' && (
        <canvas
          ref={pad} width={1200} height={480} className="pad" aria-label={t('Draw your signature here')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            active.current = true
            strokes.current.push([point(e)])
            paint()
          }}
          onPointerMove={(e) => {
            if (!active.current) return
            strokes.current.at(-1)!.push(point(e))
            paint()
          }}
          onPointerUp={() => { active.current = false }}
          onPointerCancel={() => { active.current = false }}
        />
      )}
      {mode === 'Type' && (
        <>
          <div className="field">
            <label htmlFor="signature-name">{t('Your name')}</label>
            <input id="signature-name" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="hands">
            {HANDS.map(([family, weight], i) => (
              <button key={family} aria-pressed={hand === i} aria-label={t('Handwriting {n}', { n: i + 1 })} style={{ fontFamily: `"${family}"`, fontWeight: weight, color: ink }} onClick={() => setHand(i)}>
                {name || t('Your name')}
              </button>
            ))}
          </div>
        </>
      )}
      {mode === 'Upload' && (
        <div className="field">
          <label htmlFor="signature-file">{t('Picture of your signature')}</label>
          <input id="signature-file" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => useUpload(e.target.files?.[0])} />
          <small>{t('A PNG with a clear background looks best.')}</small>
        </div>
      )}

      {mode !== 'Upload' && (
        <>
          <div className="inks">
            {INKS.map(([label, color]) => (
              <label key={color} className="choice"><input type="radio" name="ink" checked={ink === color} onChange={() => setInk(color)} /><span>{t(label)}</span></label>
            ))}
            {mode === 'Draw' && <button className="plain" onClick={() => { strokes.current = []; paint() }}>{t('Clear')}</button>}
          </div>
          <button className="secondary" onClick={() => (mode === 'Draw' ? use(pad.current!, 'Draw your signature first.') : useTyped())}>{t('Use this signature')}</button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
