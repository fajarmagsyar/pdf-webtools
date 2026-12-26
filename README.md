# Suka PDF

PDF tools that run on your own machine: merge, split, organize, compress, sign, redact, watermark,
number, protect and unlock, plus conversion between PDF and JPG, PNG, Word, PowerPoint and Excel.

## Run it

Needs [uv](https://docs.astral.sh/uv/), Node 22 or newer, and LibreOffice (for Office files to PDF).

```sh
npm --prefix web install
npm --prefix web run build
cd server && uv run uvicorn suka.app:app --port 8000
```

Open http://localhost:8000.

For development, run the server with `--reload` and `npm --prefix web run dev` next to it, then open
http://localhost:5173. Tests: `cd server && uv run pytest -n 4`.

## Layout

- `server/suka/app.py`: HTTP endpoints, limits and the list of tools
- `server/suka/edit.py`: PDF in, PDF out
- `server/suka/convert.py`: conversions
- `web/src/tools.ts`: every tool's name, description and settings, which the interface is built from

To add a tool, write a function in `server/suka`, register it in `TOOLS` in `app.py`, and describe it in `tools.ts`.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `SUKA_MAX_MB` | 200 | Largest upload for one job |
| `SUKA_OFFICE_WORKERS` | 2 | LibreOffice conversions at the same time |
| `SUKA_RAM_DIR` | /dev/shm | Memory-backed folder for running jobs. Must be tmpfs, or the server won't start |
| `SUKA_OFFICE_TIMEOUT` | 120 | Seconds before an Office conversion is stopped |

## Good to know

- **Files are never written to disk.** Jobs run in a RAM folder that is emptied before the result is sent, so the
  server needs Linux and enough memory for the uploads in progress. The operating system can still move memory to
  swap; turn swap off or encrypt it if that matters to you.
- **Language**: Indonesian by default, English from the header. Texts are in `web/src/i18n.ts` and `server/suka/i18n.py`.
- **Redaction** deletes text and image pixels under each box, form fields and comments that touch it, all
  metadata and attachments. Vector drawings are deleted only when a box covers them completely.
- **Signatures** are pictures placed on the page, not certificate-based digital signatures.
- **PDF to Word, PowerPoint and Excel** rebuild a layout that PDF doesn't store, so complex pages need touching up.
  There is no OCR: scanned pages come through as pictures.
- **Font**: Apple devices show San Francisco. Its licence doesn't allow serving it as a web font, so other
  systems use a locally installed SF Pro, or Inter, which is bundled.
- **Before putting this on the public internet**, add rate limits and run it in a container. It opens
  untrusted files with LibreOffice and has no accounts.
- **Licence**: PyMuPDF is AGPL-3.0 or commercial. That matters if you offer this as a closed-source service.
