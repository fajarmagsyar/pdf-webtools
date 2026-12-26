// pdf.js loads these at runtime to draw PDFs that don't embed their fonts or use rarer image formats.
import { cpSync, rmSync } from 'node:fs'

rmSync('public/pdfjs', { recursive: true, force: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true })
}
