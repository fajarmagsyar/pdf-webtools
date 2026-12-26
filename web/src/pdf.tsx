import type { Text } from './i18n'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useEffect, useRef, useState } from 'react'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type Pdf = pdfjs.PDFDocumentProxy

export function usePdf(file: File | undefined) {
  const [state, setState] = useState<{ file?: File; pdf?: Pdf; error?: Text }>({})
  useEffect(() => {
    if (!file) return
    let task: pdfjs.PDFDocumentLoadingTask | undefined
    let live = true
    file.arrayBuffer().then((data) => {
      if (!live) return
      task = pdfjs.getDocument({
        data,
        cMapUrl: '/pdfjs/cmaps/',
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        wasmUrl: '/pdfjs/wasm/',
        iccUrl: '/pdfjs/iccs/',
      })
      return task.promise.then((pdf) => live && setState({ file, pdf }))
    }).catch((e) => {
      if (!live) return
      const locked = e?.name === 'PasswordException'
      setState({ file, error: locked ? 'This PDF is password protected. Use Unlock PDF first.' : 'This file can’t be opened. It may be damaged or not a PDF.' })
    })
    return () => {
      live = false
      task?.destroy()
    }
  }, [file])
  return state.file === file ? state : {}
}

/** Draws one page to fit its container's width, once it is near the screen. */
export function PageView({ pdf, index, rotate = 0 }: { pdf: Pdf; index: number; rotate?: number }) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [near, setNear] = useState(false)
  const [ratio, setRatio] = useState(1.414)
  const [drawn, setDrawn] = useState(false)

  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '600px' })
    seen.observe(holder.current!)
    return () => seen.disconnect()
  }, [])

  useEffect(() => {
    if (!near) return
    let live = true
    let render: pdfjs.RenderTask | undefined
    pdf.getPage(index + 1).then((page) => {
      if (!live || !canvas.current || !holder.current) return
      const base = page.getViewport({ scale: 1 })
      const scale = (holder.current.clientWidth * Math.min(devicePixelRatio, 2)) / base.width
      const viewport = page.getViewport({ scale })
      setRatio(base.height / base.width)
      canvas.current.width = Math.round(viewport.width)
      canvas.current.height = Math.round(viewport.height)
      render = page.render({ canvas: canvas.current, viewport })
      return render.promise.then(() => live && setDrawn(true))
    }).catch(() => {}) // cancelled, or the document was closed
    return () => {
      live = false
      render?.cancel()
    }
  }, [pdf, index, near])

  // A page on its side is scaled so that it still fits the same frame.
  const turned = rotate % 180 !== 0
  return (
    <div className="page" ref={holder} style={{ aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvas} className={drawn ? 'drawn' : ''} style={{ transform: `rotate(${rotate}deg) scale(${turned ? Math.min(ratio, 1 / ratio) : 1})` }} />
    </div>
  )
}
