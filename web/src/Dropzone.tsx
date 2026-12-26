import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from './i18n'
import { shake } from './motion'

type Props = { accept: string[]; multiple?: boolean; onFiles: (files: File[]) => void }

/** The whole window takes files, so a near miss doesn't make the browser open them. */
function useFileDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  const latest = useRef(onFiles)
  latest.current = onFiles

  useEffect(() => {
    const isFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files')
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])]
      if (files.length) latest.current(files)
    }
    const hover = (e: DragEvent) => {
      if (!isFiles(e)) return
      e.preventDefault()
      setOver(true)
    }
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false) }
    const drop = (e: DragEvent) => {
      if (!isFiles(e)) return
      e.preventDefault()
      setOver(false)
      latest.current([...e.dataTransfer!.files])
    }
    addEventListener('paste', paste)
    addEventListener('dragover', hover)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('paste', paste)
      removeEventListener('dragover', hover)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
    }
  }, [])
  return over
}

const DropIcon = () => (
  <svg className="drop-icon" viewBox="0 0 72 64" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="M4 38v20h64V38" />
    <g className="falling">
      <path d="M22 4h20l10 10v32H22z" fill="var(--mark)" />
      <path d="M42 4v10h10M37 20v17m-7-7 7 7 7-7" />
    </g>
  </svg>
)

/** The dashed edge is drawn, not a CSS border, so that the dashes can move. */
const Edge = () => <svg className="edge" aria-hidden="true"><rect width="100%" height="100%" /></svg>

/** Change `refused` to shake the zone after files it can't take. */
export function Dropzone({ accept, multiple, onFiles, refused = 0, children }: Props & { refused?: number; children?: ReactNode }) {
  const over = useFileDrop(onFiles)
  const input = useRef<HTMLInputElement>(null)
  const zone = useRef<HTMLDivElement>(null)
  useEffect(() => { if (refused) shake(zone.current) }, [refused])
  return (
    <div>
      {/* The button's click bubbles up to here, so a click anywhere in the zone opens the picker. */}
      <div ref={zone} className={over ? 'dropzone over' : 'dropzone'} onClick={() => input.current!.click()}>
        <Edge />
        <DropIcon />
        <strong>{t(over ? 'Let go to add' : multiple ? 'Drop files here' : 'Drop a file here')}</strong>
        <span className="or">{t('or')}</span>
        <button className="primary">{t(multiple ? 'Choose files' : 'Choose a file')}</button>
        {children}
      </div>
      <input
        ref={input} type="file" hidden multiple={multiple} accept={accept.join(',')}
        onChange={(e) => {
          onFiles([...e.target.files!])
          e.target.value = ''
        }}
      />
    </div>
  )
}

/** The smaller version, for when there are files on screen already. */
export function AddMore({ accept, multiple, onFiles }: Props) {
  const over = useFileDrop(onFiles)
  return (
    <>
      <label className={multiple ? 'dropzone small' : 'plain'}>
        {multiple ? <><Edge /><strong>{t('Add more files')}</strong> <span>{t('or drop them here')}</span></> : t('Use a different file')}
        <input
          type="file" className="unseen" multiple={multiple} accept={accept.join(',')}
          onChange={(e) => {
            onFiles([...e.target.files!])
            e.target.value = ''
          }}
        />
      </label>
      {over && <div className="drop-cover"><div className="dropzone over"><Edge /><DropIcon /><strong>{t('Let go to add')}</strong></div></div>}
    </>
  )
}
