import type { ReactNode } from 'react'

/* Each picture is made of the same sheet of paper, with the part the tool changes in green. */

const Sheet = ({ x = 9, y = 4, w = 26, h = 34, fold = 7, fill = '#fff' }) => (
  <>
    <path d={`M${x} ${y}h${w - fold}l${fold} ${fold}v${h - fold}h${-w}z`} fill={fill} />
    <path d={`M${x + w - fold} ${y}v${fold}h${fold}`} fill="none" />
  </>
)

const Lines = ({ x = 14, ys, w = 16 }: { x?: number; ys: number[]; w?: number }) => (
  <path d={ys.map((y) => `M${x} ${y}h${w}`).join('')} fill="none" />
)

const Letter = ({ children, x, y, s }: { children: string; x: number; y: number; s: number }) => (
  <text x={x} y={y} fontSize={s} fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">{children}</text>
)

const Convert = ({ from, to }: { from?: string; to: string }) => (
  <>
    <Sheet x={5} />
    {from ? <Letter x={17} y={21} s={12}>{from}</Letter> : <Lines x={10} ys={[15, 20]} w={13} />}
    <rect x="14" y="25" width="26" height="13" fill="var(--mark)" />
    <Letter x={27} y={35} s={9.5}>{to}</Letter>
  </>
)

const ART: Record<string, ReactNode> = {
  merge: <><Sheet x={4} y={3} w={22} h={28} /><Sheet x={16} y={11} w={24} h={29} fill="var(--mark)" /></>,
  split: <><path d="M9 4h19l7 7v8H9z" fill="#fff" /><path d="M28 4v7h7" fill="none" /><path d="M9 26h26v13H9z" fill="var(--mark)" /><path d="M4 22.500h36" strokeDasharray="3 3" fill="none" /></>,
  organize: <><path d="M5 4h14v16H5zM25 4h14v16H25zM5 25h14v15H5z" fill="#fff" /><path d="M27 22h14v16H27z" fill="var(--mark)" /></>,
  compress: <><path d="M22 2v10m-4-4 4 4 4-4M22 42V32m-4 4 4-4 4 4" fill="none" /><path d="M7 16h30v12H7z" fill="var(--mark)" /></>,
  'image-to-pdf': <><path d="M5 5h28v24H5z" fill="#fff" /><circle cx="13" cy="12" r="2.500" fill="none" /><path d="m5 25 9-8 6 5 5-5 8 7" fill="none" /><rect x="14" y="26" width="26" height="13" fill="var(--mark)" /><Letter x={27} y={36} s={9.5}>PDF</Letter></>,
  'word-to-pdf': <Convert from="W" to="PDF" />,
  'powerpoint-to-pdf': <Convert from="P" to="PDF" />,
  'excel-to-pdf': <Convert from="X" to="PDF" />,
  'pdf-to-image': <Convert to="JPG" />,
  'pdf-to-word': <Convert to="DOC" />,
  'pdf-to-powerpoint': <Convert to="PPT" />,
  'pdf-to-excel': <Convert to="XLS" />,
  sign: <><Sheet /><Lines ys={[15, 20]} /><path d="M9 26h26v12H9z" fill="var(--mark)" /><path d="M13 33c3-6 5-6 4-1s4-3 5-2 0 3 3 1 3-1 6-1" fill="none" /></>,
  redact: <><Sheet /><Lines ys={[15, 33]} /><path d="M13 20h18v7H13z" fill="currentColor" /></>,
  watermark: <><Sheet /><path d="m9 31 26-18v8L9 38z" fill="var(--mark)" /></>,
  'page-numbers': <><Sheet /><Lines ys={[15, 20]} /><path d="M16 25h12v13H16z" fill="var(--mark)" /><Letter x={22} y={35.500} s={11}>1</Letter></>,
  protect: <><path d="M14 19v-6a8 8 0 0 1 16 0v6" fill="none" /><path d="M8 19h28v20H8z" fill="var(--mark)" /><path d="M22 26v6" fill="none" /></>,
  unlock: <><path d="M14 19v-8a8 8 0 0 1 15.500-2.500" fill="none" /><path d="M8 19h28v20H8z" fill="#fff" /><path d="M22 26v6" stroke="currentColor" fill="none" /></>,
}

export const Pictogram = ({ id }: { id: string }) => (
  <svg className="pictogram" viewBox="0 0 44 44" stroke="currentColor" strokeWidth="1.750" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    {ART[id]}
  </svg>
)
