import { useEffect, useMemo, useRef, useState } from 'react'
import { findText, runTool, size, type Box, type Progress, type Result } from './api'
import { Link, takeHandoff } from './App'
import { Canvas, withId, type Mark } from './Canvas'
import { AddMore, Dropzone } from './Dropzone'
import { Fields } from './Fields'
import { FileList, type Item } from './FileList'
import { lang, t, type Text } from './i18n'
import { OrganizeGrid, SelectGrid, type PageRef } from './PageGrid'
import { shake, useCount } from './motion'
import { usePdf } from './pdf'
import { SignatureMaker, type Signature } from './SignatureMaker'
import { accepts, extension, TOOLS, type Options, type Tool } from './tools'

let nextId = 1
const toItems = (files: File[]): Item[] => files.map((file) => ({ id: nextId++, file }))
const box = ({ page, x, y, w, h }: Box): Box => ({ page, x, y, w, h })

export function ToolPage({ tool }: { tool: Tool }) {
  const [items, setItems] = useState<Item[]>(() => {
    const files = takeHandoff()
    return accepts(tool, files) ? toItems(files) : []
  })
  const [options, setOptions] = useState<Options>(() => Object.fromEntries((tool.fields ?? []).map((f) => [f.key, f.value])))
  const [{ error, tries }, setFault] = useState({ error: '', tries: 0 })
  const setError = (error: string) => setFault((was) => ({ error, tries: was.tries + (error ? 1 : 0) }))
  const foot = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const job = useRef<AbortController>(null)

  const [pages, setPages] = useState<PageRef[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [terms, setTerms] = useState<string[]>([])
  const [signature, setSignature] = useState<Signature | null>(null)

  const byPage = tool.view !== 'files'
  const file = items[0]?.file
  const { pdf, error: openError } = usePdf(byPage ? file : undefined)
  const allPages = useMemo(() => Array.from({ length: pdf?.numPages ?? 0 }, (_, index) => ({ index, rotate: 0 })), [pdf])
  useEffect(() => setPages(allPages), [allPages])
  useEffect(() => () => job.current?.abort(), [])

  const add = (files: File[]) => {
    if (!files.length || progress || result) return
    const good = files.filter((f) => tool.accept.includes(extension(f.name)))
    const bad = files.length - good.length
    setError(bad ? t(bad === 1 ? 'One file was skipped. This tool opens {types}.' : '{n} files were skipped. This tool opens {types}.', { n: bad, types: kinds(tool) }) : '')
    if (tool.multiple) setItems((now) => [...now, ...toItems(good)])
    else if (good.length) {
      setItems(toItems(good.slice(0, 1)))
      setSelected([])
      setMarks([])
      setTerms([])
    }
  }

  const missing: Text | '' | null = (() => {
    if (items.length < (tool.minFiles ?? 1)) return 'Add at least two files to merge.'
    if (byPage && !pdf) return openError ? '' : 'Opening the file.'
    if (tool.view === 'split' && options.mode === 'extract' && !selected.length) return 'Click the pages you want to keep.'
    if (tool.view === 'split' && options.mode === 'ranges' && !String(options.ranges).trim()) return 'Enter the ranges to split.'
    if (tool.view === 'sign' && !signature) return 'Create your signature first.'
    if (tool.view === 'sign' && !marks.length) return 'Click on a page to place your signature.'
    if (tool.view === 'redact' && !marks.length) return 'Drag over anything you want to remove.'
    if ('password' in options && !options.password) return 'Enter a password.'
    if ('text' in options && !String(options.text).trim()) return 'Enter the watermark text.'
    return null
  })()

  const run = async () => {
    const extra = {
      files: {},
      pages: { pages: pages.map((p) => ({ ...p, rotate: p.rotate % 360 })) },
      split: options.mode === 'extract' ? { pages: selected } : {},
      sign: { placements: marks.map(box) },
      redact: { areas: marks.map(box), terms },
    }[tool.view]
    const files = items.map((i) => i.file)
    if (tool.view === 'sign') files.push(signature!.file)
    job.current = new AbortController()
    setError('')
    setProgress({ stage: 'Uploading', part: 0 })
    try {
      setResult(await runTool(tool.id, files, { ...options, ...extra }, setProgress, job.current.signal))
      scrollTo(0, 0)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setProgress(null)
    }
  }

  const reset = () => {
    setResult(null)
    setItems([])
    setSelected([])
    setMarks([])
    setTerms([])
  }

  if (result) return <Done tool={tool} result={result} onReset={reset} onBack={() => setResult(null)} />

  if (!items.length) {
    return (
      <section className="desk">
        <div className="desk-text">
          <h1>{t(tool.name)}</h1>
          <p>{t(tool.about)}</p>
          {error && <p key={tries} className="error" role="alert">{error}</p>}
        </div>
        <Dropzone accept={tool.accept} multiple={tool.multiple} onFiles={add} refused={tries}>
          <small>{kinds(tool)}</small>
        </Dropzone>
      </section>
    )
  }

  const busy = progress !== null
  return (
    <div className="work">
      <section className="work-main" inert={busy}>
        {tool.view === 'files' ? (
          <>
            <FileList items={items} onChange={setItems} ordered={['merge', 'image-to-pdf'].includes(tool.id) && items.length > 1} />
            {tool.multiple && <AddMore accept={tool.accept} multiple onFiles={add} />}
          </>
        ) : openError ? (
          <p className="error" role="alert">{t(openError)}</p>
        ) : !pdf ? (
          <p className="quiet waiting">{t('Opening {name}', { name: file.name })}</p>
        ) : tool.view === 'pages' ? (
          <OrganizeGrid pdf={pdf} pages={pages} onChange={setPages} />
        ) : tool.view === 'split' ? (
          <SelectGrid pdf={pdf} selected={options.mode === 'extract' ? selected : null} onChange={setSelected} />
        ) : tool.view === 'redact' ? (
          <Canvas pdf={pdf} marks={marks} onChange={setMarks} draw />
        ) : (
          <Canvas
            pdf={pdf} marks={marks} onChange={setMarks} ratio={signature?.ratio}
            onPlace={(page, x, y, pageRatio) => {
              if (!signature) return setError(t('Create your signature first, then click where it should go.'))
              setError('')
              let w = 0.28
              let h = (w * pageRatio) / signature.ratio
              if (h > 0.15) [w, h] = [(w * 0.15) / h, 0.15]
              setMarks([...marks, withId({ page, w, h, x: Math.min(Math.max(x - w / 2, 0), 1 - w), y: Math.min(Math.max(y - h / 2, 0), 1 - h) })])
            }}
          >
            {signature && <img src={signature.url} alt="" draggable={false} />}
          </Canvas>
        )}
      </section>

      <aside className="work-side">
        <div className="side-body" inert={busy}>
          <h1>{t(tool.name)}</h1>
          {byPage && <p className="quiet file-line">{file.name}{pdf && `, ${pdf.numPages === 1 ? t('1 page') : t('{n} pages', { n: pdf.numPages })}`}</p>}
          {!tool.multiple && <div className="add-row">
            <AddMore accept={tool.accept} onFiles={add} />
            {tool.view === 'pages' && pages !== allPages && <button className="plain" onClick={() => setPages(allPages)}>{t('Undo all changes')}</button>}
          </div>}
          {tool.view === 'sign' && (signature ? (
            <div className="signature">
              <img src={signature.url} alt={t('Your signature')} />
              <button className="plain" onClick={() => { setSignature(null); setMarks([]) }}>{t('Make a new one')}</button>
              <small>{t('This adds a picture of your signature. It is not a certificate-based digital signature.')}</small>
            </div>
          ) : <SignatureMaker onDone={(s) => { setSignature(s); setError('') }} />)}
          {tool.view === 'redact' && (
            <RedactSearch
              file={file}
              onFound={(term, hits) => { setTerms((now) => [...new Set([...now, term])]); setMarks((m) => [...m, ...hits.map(withId)]) }}
              count={marks.length} onClear={() => { setMarks([]); setTerms([]) }}
            />
          )}
          {tool.view === 'split' && options.mode === 'extract' && pdf && (
            <p className="quiet">{t('{n} of {total} selected', { n: selected.length, total: pdf.numPages })}</p>
          )}
          <Fields fields={tool.fields ?? []} options={options} onChange={setOptions} />
        </div>
        <div className="side-foot" ref={foot}>
          {error && <p key={tries} className="error" role="alert">{error}</p>}
          {!busy && missing && <p className="quiet hint">{t(missing)}</p>}
          {progress ? (
            <ProgressBar {...progress} />
          ) : (
            // Still clickable when something is missing, so that a click can point at what.
            <button
              className={missing === null ? 'primary ready' : 'primary'} aria-disabled={missing !== null}
              onClick={(e) => (missing === null ? run() : shake(foot.current!.querySelector('.hint') ?? e.currentTarget))}
            >
              {t(tool.action)}
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}

const kinds = (tool: Tool) =>
  tool.id === 'merge' ? t('PDF, images, Word, PowerPoint and Excel files')
    : t('{types} files', { types: new Intl.ListFormat(lang).format(tool.accept.filter((a) => !['.jpeg', '.tiff'].includes(a)).map((a) => a.slice(1).toUpperCase())) })

function ProgressBar({ stage, part }: Progress) {
  const percent = Math.round(part * 100)
  const shown = useCount(part * 100)
  return (
    <div className="progress">
      <p><span role="status"><span key={stage} className="stage">{t(stage)}</span></span><b>{Math.round(shown)}%</b></p>
      <div className="bar" role="progressbar" aria-label={t(stage)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <i style={{ width: `${shown}%` }} />
      </div>
    </div>
  )
}

function RedactSearch({ file, onFound, count, onClear }: {
  file: File
  onFound: (term: string, hits: Box[]) => void
  count: number
  onClear: () => void
}) {
  const [term, setTerm] = useState('')
  const [status, setStatus] = useState('')
  const search = async () => {
    const text = term.trim()
    if (!text) return
    setStatus(t('Searching'))
    try {
      const hits = await findText(file, text)
      setStatus(t(
        hits.length === 1 ? 'Marked 1 match for “{term}”.' : hits.length ? 'Marked {n} matches for “{term}”.'
          : '“{term}” was not found. Scanned pages can’t be searched, so mark those by hand.',
        { n: hits.length, term: text },
      ))
      if (hits.length) {
        onFound(text, hits)
        setTerm('')
      }
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  return (
    <>
      <form className="field" onSubmit={(e) => { e.preventDefault(); search() }}>
        <label htmlFor="redact-term">{t('Find and mark text')}</label>
        <div className="with-suffix">
          <input id="redact-term" value={term} maxLength={200} placeholder={t('A name or number')} onChange={(e) => setTerm(e.target.value)} />
          <button className="secondary">{t('Mark all')}</button>
        </div>
        {status && <small role="status">{status}</small>}
      </form>
      <p className="quiet">
        <span key={count} className="bump">{count === 1 ? t('1 area marked.') : t('{n} areas marked.', { n: count })}</span> {count > 0 && <button className="plain" onClick={onClear}>{t('Clear all')}</button>}
      </p>
      <p className="quiet">{t('Text and image pixels under each box are deleted, along with the document’s metadata and attachments. This can’t be undone in the new file, so keep your original.')}</p>
    </>
  )
}

function Done({ tool, result, onReset, onBack }: { tool: Tool; result: Result; onReset: () => void; onBack: () => void }) {
  const [url, setUrl] = useState('')
  const [started, setStarted] = useState(0)
  useEffect(() => {
    if (!started) return
    const timer = setTimeout(() => setStarted(0), 2500)
    return () => clearTimeout(timer)
  }, [started])
  useEffect(() => {
    const next = URL.createObjectURL(result.blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [result])
  const file = useMemo(() => new File([result.blob], result.name, { type: result.blob.type }), [result])
  const next = TOOLS.filter((other) => ![tool.id, 'unlock', 'merge'].includes(other.id) && tool.id !== 'protect' && accepts(other, [file]))
  const saved = result.before && result.after ? Math.round((1 - result.after / result.before) * 100) : 0

  return (
    <>
      <section className="desk">
        <div className="desk-text">
          <h1>{t('Your file is ready')}</h1>
          {saved > 0 && <p>{t('{before} is now {after}, {n}% smaller.', { before: size(result.before!), after: size(result.after!), n: saved })}</p>}
          {result.note && <p>{result.note}</p>}
          <p className="desk-links">
            <button className="plain" onClick={onBack}>{t('Change settings')}</button>
            <button className="plain" onClick={onReset}>{t('Start with a new file')}</button>
          </p>
        </div>
        <div className="stack">
          <div className="sheet held">
            <svg className="tick" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22" /><path d="m14 25 7 7 14-15" /></svg>
            <ul><li>{result.name}</li></ul>
            <p>{size(result.blob.size)}</p>
            <a className="primary download" href={url} download={result.name} onClick={() => setStarted((n) => n + 1)}>
              <span key={started ? 1 : 0} className="stage" role="status">{t(started ? 'Download started' : 'Download')}</span>
            </a>
          </div>
        </div>
      </section>
      {next.length > 0 && (
        <section className="next">
          <h2>{t('Do something else with this file')}</h2>
          <p>{next.map((other) => <Link key={other.id} to={`/${other.id}`} files={[file]}>{t(other.name)}</Link>)}</p>
        </section>
      )}
    </>
  )
}
