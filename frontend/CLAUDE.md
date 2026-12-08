# Frontend

React 19.3 SPA built with Vite 8, TypeScript 6.0 `strict`, served from GitHub Pages at `https://mrzemieniuk.github.io/pdf-insight/`.

## Structure

- `src/components/` — UI only. No fetch calls, no parsing.
- `src/lib/` — pure logic: `schema.ts` (Zod), PDF extraction (`pdf.ts`), text cleanup, history (localStorage), Polish UI messages (`messages.ts`).
- `src/api/` — the single client for the backend (`analyze.ts`). Maps HTTP errors to error codes; components show messages from `messages.ts`.
- Tests sit next to the code as `*.test.ts(x)` and run with Vitest.

## Rules

- Stay on TypeScript 6.0.x. TypeScript 7 is out, but typescript-eslint supports only TS < 6.1. Re-check before upgrading.

- `vite.config.ts` has `base: '/pdf-insight/'`. Asset paths must work under that prefix.
- One view, no router. Do not add react-router.
- Backend URL only from `import.meta.env.VITE_API_URL`. Never hardcode it.
- pdf.js worker: import it with Vite's `?url` suffix so the path survives the `base` prefix. Test it in `npm run preview`, not only in dev.
- The backend response is validated with Zod before anything is rendered. Invalid response = error state, never a partial render.
- Upload accepts PDF only, max 10 MB. The `%PDF` header in the first 1 KB (read with `file.slice`) is authoritative; MIME and `.pdf` extension are only hints, because MIME is often empty on drag & drop. Checked before parsing the whole file.
- UI states are explicit: `idle` (empty), `extracting`, `analyzing`, `done`, `error` (with a retry button). Use a discriminated union, not loose booleans.
- Before upload, the empty state tells the user the document text is sent to an AI API (Google Vertex AI).
- localStorage can throw or be empty. Wrap every read and write in try/catch.
- Accessibility: the drop zone is reachable and usable with the keyboard, focus is visible, contrast meets WCAG AA, layout works from 360 px.
- Render model output as text only. No `dangerouslySetInnerHTML`, no markdown-to-HTML.
- OCR (tesseract.js) runs only from files of this site under `<base>/ocr/` (copied by `build/ocr-assets.ts`), never from a CDN. The image of a page is never sent anywhere: only the recognised text is. A test guards both (ADR 0013).
- No `any`, no `console.log`. ESLint and Prettier must pass.
