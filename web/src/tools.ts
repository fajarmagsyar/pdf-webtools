import type { Text } from './i18n'

export type Options = Record<string, string | number | boolean>

export type Field = {
  key: string
  label: Text
  when?: (options: Options) => boolean
} & (
  | { type: 'choice'; value: string; choices: { value: string; label: Text; hint?: Text }[] }
  | { type: 'text' | 'password'; value: string; placeholder?: string; hint?: Text }
  | { type: 'number'; value: number; min: number; max: number; suffix?: string }
  | { type: 'check'; value: boolean }
)

export type Tool = {
  id: string
  name: Text
  group: Text
  about: Text
  accept: string[]
  action: Text
  /** Which workspace the files open in. */
  view: 'files' | 'pages' | 'split' | 'sign' | 'redact'
  multiple?: boolean
  minFiles?: number
  fields?: Field[]
}

const PDF = ['.pdf']
const IMAGES = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.bmp', '.gif']
const WORD = ['.docx', '.doc', '.odt', '.rtf', '.txt']
const SLIDES = ['.pptx', '.ppt', '.odp']
const SHEETS = ['.xlsx', '.xls', '.ods', '.csv']

export const GROUPS: Text[] = ['Organize', 'Convert to PDF', 'Convert from PDF', 'Edit and secure']

export const TOOLS: Tool[] = [
  {
    id: 'merge', name: 'Merge PDF', group: 'Organize', view: 'files', multiple: true, minFiles: 2, action: 'Merge files',
    about: 'Join PDFs, images and Office files into one PDF, in the order you choose.',
    accept: [...PDF, ...IMAGES, ...WORD, ...SLIDES, ...SHEETS],
    fields: [{ key: 'bookmarks', type: 'check', label: 'Add a bookmark for each file', value: true }],
  },
  {
    id: 'split', name: 'Split PDF', group: 'Organize', view: 'split', action: 'Split PDF', accept: PDF,
    about: 'Cut a PDF into several files, or pull out only the pages you need.',
    fields: [
      {
        key: 'mode', type: 'choice', label: 'How to split', value: 'extract',
        choices: [
          { value: 'extract', label: 'Pick pages', hint: 'Selected pages go into one new PDF' },
          { value: 'ranges', label: 'By range', hint: 'One PDF for each range' },
          { value: 'every', label: 'Every few pages', hint: 'Equal parts from start to end' },
        ],
      },
      { key: 'ranges', type: 'text', label: 'Ranges', value: '', placeholder: '1-3, 4-7, 8-', hint: 'Separate with commas. “8-” runs to the last page.', when: (o) => o.mode === 'ranges' },
      { key: 'every', type: 'number', label: 'Pages in each file', value: 1, min: 1, max: 1000, when: (o) => o.mode === 'every' },
    ],
  },
  {
    id: 'organize', name: 'Organize pages', group: 'Organize', view: 'pages', action: 'Save PDF', accept: PDF,
    about: 'Reorder, rotate and delete pages.',
  },
  {
    id: 'compress', name: 'Compress PDF', group: 'Organize', view: 'files', multiple: true, action: 'Compress', accept: PDF,
    about: 'Make a PDF smaller for email and uploads.',
    fields: [{
      key: 'level', type: 'choice', label: 'Compression', value: 'balanced',
      choices: [
        { value: 'light', label: 'Light', hint: 'Images at 200 dpi, good for print' },
        { value: 'balanced', label: 'Balanced', hint: 'Images at 144 dpi, good for most uses' },
        { value: 'strong', label: 'Strong', hint: 'Images at 96 dpi, visibly softer' },
      ],
    }],
  },
  {
    id: 'image-to-pdf', name: 'JPG, PNG to PDF', group: 'Convert to PDF', view: 'files', multiple: true, action: 'Make PDF', accept: IMAGES,
    about: 'Put photos and scans into one PDF, one image to a page.',
    fields: [
      {
        key: 'size', type: 'choice', label: 'Page size', value: 'a4',
        choices: [{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }, { value: 'fit', label: 'Same as image' }],
      },
      {
        key: 'margin', type: 'choice', label: 'Margin', value: 'small',
        choices: [{ value: 'none', label: 'None' }, { value: 'small', label: 'Small' }, { value: 'large', label: 'Large' }],
      },
    ],
  },
  { id: 'word-to-pdf', name: 'Word to PDF', group: 'Convert to PDF', view: 'files', multiple: true, action: 'Convert to PDF', accept: WORD, about: 'DOCX, DOC, ODT, RTF and plain text.' },
  { id: 'powerpoint-to-pdf', name: 'PowerPoint to PDF', group: 'Convert to PDF', view: 'files', multiple: true, action: 'Convert to PDF', accept: SLIDES, about: 'PPTX, PPT and ODP, one slide to a page.' },
  { id: 'excel-to-pdf', name: 'Excel to PDF', group: 'Convert to PDF', view: 'files', multiple: true, action: 'Convert to PDF', accept: SHEETS, about: 'XLSX, XLS, ODS and CSV.' },
  {
    id: 'pdf-to-image', name: 'PDF to JPG, PNG', group: 'Convert from PDF', view: 'files', multiple: true, action: 'Convert to images', accept: PDF,
    about: 'Save every page as a picture.',
    fields: [
      { key: 'format', type: 'choice', label: 'Format', value: 'jpg', choices: [{ value: 'jpg', label: 'JPG', hint: 'Smaller files' }, { value: 'png', label: 'PNG', hint: 'Sharper text and lines' }] },
      { key: 'dpi', type: 'number', label: 'Resolution', value: 150, min: 36, max: 600, suffix: 'dpi' },
    ],
  },
  { id: 'pdf-to-word', name: 'PDF to Word', group: 'Convert from PDF', view: 'files', multiple: true, action: 'Convert to Word', accept: PDF, about: 'An editable DOCX with text, images and tables.' },
  { id: 'pdf-to-powerpoint', name: 'PDF to PowerPoint', group: 'Convert from PDF', view: 'files', multiple: true, action: 'Convert to PowerPoint', accept: PDF, about: 'A PPTX with one slide per page and editable text.' },
  { id: 'pdf-to-excel', name: 'PDF to Excel', group: 'Convert from PDF', view: 'files', multiple: true, action: 'Convert to Excel', accept: PDF, about: 'Tables pulled into an XLSX, one sheet each.' },
  { id: 'sign', name: 'Sign PDF', group: 'Edit and secure', view: 'sign', action: 'Save signed PDF', accept: PDF, about: 'Draw, type or upload your signature and place it on the page.' },
  { id: 'redact', name: 'Redact PDF', group: 'Edit and secure', view: 'redact', action: 'Redact permanently', accept: PDF, about: 'Black out private details and delete the text underneath.' },
  {
    id: 'watermark', name: 'Watermark', group: 'Edit and secure', view: 'files', action: 'Add watermark', accept: PDF,
    about: 'Stamp text across every page.',
    fields: [
      { key: 'text', type: 'text', label: 'Text', value: 'DRAFT' },
      { key: 'style', type: 'choice', label: 'Direction', value: 'diagonal', choices: [{ value: 'diagonal', label: 'Diagonal' }, { value: 'horizontal', label: 'Horizontal' }] },
      { key: 'opacity', type: 'number', label: 'Opacity', value: 20, min: 5, max: 100, suffix: '%' },
    ],
  },
  {
    id: 'page-numbers', name: 'Page numbers', group: 'Edit and secure', view: 'files', action: 'Add page numbers', accept: PDF,
    about: 'Number the pages at the top or bottom.',
    fields: [
      { key: 'style', type: 'choice', label: 'Style', value: 'n', choices: [{ value: 'n', label: '1' }, { value: 'n_of_total', label: '1 / 12' }, { value: 'page_n', label: 'Page 1' }] },
      { key: 'edge', type: 'choice', label: 'Edge', value: 'bottom', choices: [{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }] },
      { key: 'position', type: 'choice', label: 'Side', value: 'center', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }] },
      { key: 'start', type: 'number', label: 'Start at', value: 1, min: 0, max: 100000 },
      { key: 'skip_first', type: 'check', label: 'Skip the first page', value: false },
    ],
  },
  { id: 'protect', name: 'Protect PDF', group: 'Edit and secure', view: 'files', action: 'Set password', accept: PDF, about: 'Require a password to open the file.', fields: [{ key: 'password', type: 'password', label: 'New password', value: '', hint: 'It can’t be recovered, so keep it somewhere safe.' }] },
  { id: 'unlock', name: 'Unlock PDF', group: 'Edit and secure', view: 'files', action: 'Remove password', accept: PDF, about: 'Remove a password you already know.', fields: [{ key: 'password', type: 'password', label: 'Current password', value: '' }] },
]

export const extension = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase()

export const accepts = (tool: Tool, files: File[]) =>
  files.length > 0 && (tool.multiple || files.length === 1) && files.every((f) => tool.accept.includes(extension(f.name)))
