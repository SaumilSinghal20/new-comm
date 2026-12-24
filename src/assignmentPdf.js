// Client-side assignment PDFs (student = questions only,
// teacher = questions + solutions + rubrics).
// pdf-lib is dynamically imported so it stays out of the main bundle.
// Real selectable text, no html2canvas screenshots.
// Hindi: Noto Sans Devanagari is fetched + embedded only when the
// assignment actually contains Devanagari; Latin runs stay Helvetica.

const GREEN = [23 / 255, 111 / 255, 92 / 255]
const INK = [26 / 255, 29 / 255, 33 / 255]
const MUTED = [96 / 255, 104 / 255, 112 / 255]
const LINE = [227 / 255, 229 / 255, 224 / 255]
const PAPER = [250 / 255, 250 / 255, 248 / 255]

const DEVANAGARI = /[\u0900-\u097F]/
// Helvetica (WinAnsi) lacks a few symbols; map them, keep Devanagari intact.
function clean(text) {
  return String(text ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[—–]/g, '-')
    .replace(/[✦♨↗↓＋]/g, '')
    .replace(/[^\u0020-\u00FF\u0900-\u097F\n]/g, '?')
}

function slug(text) {
  return String(text || 'assignment').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'assignment'
}

export async function buildAssignmentPdf(draft, variant, courseName) {
  // fontkit's Devanagari shaping needs regeneratorRuntime global.
  await import('regenerator-runtime/runtime.js')
  const [{ PDFDocument, StandardFonts, rgb }, fontkitModule] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ])
  const teacher = variant === 'teacher'
  const questions = (draft.questions || []).filter(q => (q.prompt || '').trim())
  if (!questions.length) throw new Error('No questions to put in a PDF yet. Generate or write questions first.')

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkitModule.default || fontkitModule)
  const helv = await doc.embedFont(StandardFonts.Helvetica)
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold)

  const allText = [draft.title, draft.lectureTitle, ...questions.flatMap(q => [q.prompt, q.solution, q.rubric])].join(' ')
  let deva = null
  let unicodeNote = ''
  if (DEVANAGARI.test(allText)) {
    try {
      const res = await fetch('https://cdn.jsdelivr.net/gh/googlefonts/noto-fonts@main/hinted/ttf/NotoSansDevanagari/NotoSansDevanagari-Regular.ttf')
      if (!res.ok) throw new Error('font fetch failed')
      deva = await doc.embedFont(await res.arrayBuffer(), { subset: true })
    } catch {
      unicodeNote = 'Note: Hindi text could not be embedded (font download failed), so Hindi characters are shown as ?. Reconnect to the internet and download again.'
    }
  }

  // Split a string into Latin / Devanagari runs so each uses a font
  // that actually has those glyphs (Noto Devanagari has no Latin).
  const runsOf = text => {
    const runs = []
    for (const ch of clean(text)) {
      const isDeva = DEVANAGARI.test(ch)
      const last = runs[runs.length - 1]
      if (last && last.deva === isDeva) last.text += ch
      else runs.push({ text: ch, deva: isDeva })
    }
    return runs
  }
  const fontFor = (run, bold) => (run.deva && deva ? deva : bold ? helvBold : helv)
  // Note: fontkit's widthOfTextAtSize crashes on Devanagari shaping
  // (missing regeneratorRuntime), so estimate Devanagari run widths;
  // drawing itself shapes correctly. Combining marks add no width.
  const widthOf = (text, size, bold) =>
    runsOf(text).reduce((sum, run) => {
      if (run.deva && deva) return sum + [...run.text].filter(ch => !/\p{Mn}/u.test(ch)).length * size * 0.54
      return sum + fontFor(run, bold).widthOfTextAtSize(run.deva ? run.text.replace(/./g, '?') : run.text, size)
    }, 0)

  const W = 595.28, H = 841.89, M = 51, CW = W - M * 2
  let page = doc.addPage([W, H])
  let y = M // distance from top
  const newPage = () => { page = doc.addPage([W, H]); y = M }
  const ensure = need => { if (y + need > H - M - 24) newPage() }

  function drawLine(text, x, size, bold, color) {
    let cx = x
    for (const run of runsOf(text)) {
      const shown = run.deva && !deva ? run.text.replace(/./g, '?') : run.text
      const font = fontFor(run, bold)
      page.drawText(shown, { x: cx, y: H - y, size, font, color: rgb(...color) })
      cx += widthOf(run.text, size, bold)
    }
    return cx
  }

  // Word-wrap with mixed-font measurement; long words break by character.
  function wrap(text, size, bold, maxWidth) {
    const lines = []
    for (const para of String(text ?? '').split('\n')) {
      let line = ''
      for (let word of para.split(/\s+/).filter(Boolean)) {
        while (widthOf(word, size, bold) > maxWidth) {
          let cut = word.length - 1
          while (cut > 1 && widthOf(word.slice(0, cut), size, bold) > maxWidth) cut--
          if (line) { lines.push(line); line = '' }
          lines.push(word.slice(0, cut)); word = word.slice(cut)
        }
        const candidate = line ? line + ' ' + word : word
        if (widthOf(candidate, size, bold) <= maxWidth) line = candidate
        else { lines.push(line); line = word }
      }
      lines.push(line)
    }
    return lines
  }

  function paragraph(text, { size = 10.5, bold = false, color = INK, leading = 15, indent = 0, gapAfter = 6, rightPad = 0 } = {}) {
    for (const line of wrap(text, size, bold, CW - indent - rightPad)) {
      ensure(leading)
      if (line) drawLine(line, M + indent, size, bold, color)
      y += leading
    }
    y += gapAfter
  }

  // Header band
  page.drawRectangle({ x: 0, y: H - 84, width: W, height: 84, color: rgb(...PAPER) })
  y = 40
  drawLine('COMMUNITYLEARN', M, 10, true, GREEN)
  const copyLabel = teacher ? 'Teacher copy — with solutions' : 'Student copy'
  drawLine(copyLabel, W - M - widthOf(copyLabel, 9, false), 9, false, MUTED)
  page.drawLine({ start: { x: M, y: H - 52 }, end: { x: W - M, y: H - 52 }, thickness: 1.6, color: rgb(...GREEN) })
  y = 84

  paragraph(draft.title || 'Assignment', { size: 19, bold: true, leading: 23, gapAfter: 4 })
  const meta = [
    courseName ? `Course: ${courseName}` : '',
    draft.lectureTitle ? `Lecture: ${draft.lectureTitle}` : '',
    `Date: ${new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}`,
    draft.deadline ? `Deadline: ${new Date(draft.deadline).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '',
    `${questions.length} questions`,
  ].filter(Boolean).join('   ·   ')
  paragraph(meta, { size: 9.5, color: MUTED, leading: 13.5, gapAfter: 10 })

  const instructions = teacher
    ? 'Teacher copy: every question is followed by its written solution and grading rubric (score out of 10). Do not share this copy with students.'
    : 'Answer every question in your own words. Write clearly — reasoning matters as much as the final answer. Solutions are not included in this copy.'
  ensure(48)
  const boxTop = y - 12
  paragraph(instructions, { size: 9.5, color: MUTED, leading: 13.5, indent: 12, gapAfter: 2, rightPad: 12 })
  page.drawRectangle({ x: M, y: H - y + 4, width: CW, height: y - boxTop - 4, borderColor: rgb(...LINE), borderWidth: 0.8 })
  y += 14
  if (unicodeNote) paragraph(unicodeNote, { size: 9, color: [0.59, 0.24, 0.24], leading: 13, gapAfter: 10 })

  questions.forEach((q, i) => {
    ensure(52)
    drawLine(`Q${i + 1}.`, M, 11, true, GREEN)
    const promptLines = wrap(q.prompt, 11, true, CW - 34)
    promptLines.forEach((line, li) => {
      if (li > 0) ensure(15.5)
      drawLine(line, M + 34, 11, true, INK)
      y += 15.5
    })
    y += 4
    if (teacher) {
      paragraph('Solution', { size: 9.5, bold: true, color: GREEN, leading: 13, indent: 34, gapAfter: 2 })
      paragraph(q.solution || '—', { size: 10.5, leading: 15, indent: 34, gapAfter: 6 })
      paragraph('Rubric (out of 10)', { size: 9.5, bold: true, color: GREEN, leading: 13, indent: 34, gapAfter: 2 })
      paragraph(q.rubric || '—', { size: 10.5, color: [58 / 255, 64 / 255, 72 / 255], leading: 15, indent: 34, gapAfter: 8 })
    } else {
      for (let r = 0; r < 5; r++) {
        ensure(23)
        page.drawLine({ start: { x: M + 34, y: H - (y + 12) }, end: { x: W - M, y: H - (y + 12) }, thickness: 0.7, color: rgb(...LINE) })
        y += 23
      }
      y += 8
    }
    if (i < questions.length - 1) {
      ensure(18)
      page.drawLine({ start: { x: M, y: H - y }, end: { x: W - M, y: H - y }, thickness: 0.7, color: rgb(...LINE) })
      y += 18
    }
  })

  const pages = doc.getPageCount()
  doc.getPages().forEach((p, idx) => {
    const footer = clean(`${draft.title || 'Assignment'} — ${teacher ? 'Teacher copy' : 'Student copy'}`)
    // Footer is Latin-only for simplicity; strip any Devanagari title chars.
    const safeFooter = footer.replace(/[\u0900-\u097F]+/g, '').replace(/\s+/g, ' ').trim()
    p.drawText(safeFooter, { x: M, y: 30, size: 8.5, font: helv, color: rgb(...MUTED) })
    const label = `Page ${idx + 1} of ${pages}`
    p.drawText(label, { x: W - M - helv.widthOfTextAtSize(label, 8.5), y: 30, size: 8.5, font: helv, color: rgb(...MUTED) })
  })

  const bytes = await doc.save()
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    filename: `${slug(draft.title)}-${teacher ? 'teacher' : 'student'}.pdf`,
    pages,
    questionCount: questions.length,
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

// Share the student PDF via Web Share (files) when supported;
// otherwise download it and copy a ready-to-paste message.
export async function shareAssignmentPdf(draft, courseName) {
  const { blob, filename, questionCount } = await buildAssignmentPdf(draft, 'student', courseName)
  const file = new File([blob], filename, { type: 'application/pdf' })
  const message = `${draft.title || 'Assignment'}${draft.lectureTitle ? ` — from lecture "${draft.lectureTitle}"` : ''}: ${questionCount} questions attached as PDF.${draft.deadline ? ` Deadline: ${new Date(draft.deadline).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : ''} — CommunityLearn`
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: draft.title || 'Assignment', text: message })
    return { shared: true, filename }
  }
  downloadBlob(blob, filename)
  let copied = false
  try { await navigator.clipboard.writeText(message); copied = true } catch { /* clipboard may be blocked */ }
  return { shared: false, filename, copied, message }
}
