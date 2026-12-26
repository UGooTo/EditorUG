/**
 * 本地 HTML → 飞书 docx blocks 转换器（Convert API 权限不可用时的降级通道）。
 * 支持：标题、段落、加粗/斜体/下划线/删除线/行内代码/链接、无序/有序列表、引用、代码块、分割线、图片、表格(转文本)。
 */

export interface FeishuRunStyle {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  inlineCode?: boolean
  link?: string
}

interface Run extends FeishuRunStyle {
  text: string
}

export type FeishuBlock = Record<string, unknown> & { __image?: { src: string; alt?: string } }

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE'])
const CONTAINER_TAGS = new Set([
  'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'BODY', 'CENTER',
  'FIGURE', 'FIGCAPTION', 'ADDRESS', 'DL', 'DT', 'DD',
])

const TEXT_FIELD: Record<number, string> = {
  2: 'text', 3: 'heading1', 4: 'heading2', 5: 'heading3', 6: 'heading4', 7: 'heading5', 8: 'heading6',
  12: 'bullet', 13: 'ordered', 15: 'quote',
}

function cleanText(t: string): string {
  return t.replace(/\u00a0/g, ' ').replace(/\r/g, '')
}

function mergeRunStyle(base: FeishuRunStyle, el: HTMLElement): FeishuRunStyle {
  const s: FeishuRunStyle = { ...base }
  const tag = el.tagName
  const cs = el.style
  if (tag === 'STRONG' || tag === 'B') s.bold = true
  if (tag === 'EM' || tag === 'I') s.italic = true
  if (tag === 'U' || tag === 'INS') s.underline = true
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') s.strike = true
  if (tag === 'CODE') s.inlineCode = true
  if (tag === 'A') {
    const href = el.getAttribute('href')
    if (href && !href.startsWith('javascript:')) s.link = href
  }
  if (cs.fontWeight === 'bold' || cs.fontWeight === 'bolder' || parseInt(cs.fontWeight, 10) >= 600) s.bold = true
  if (cs.fontStyle === 'italic') s.italic = true
  const deco = `${cs.textDecorationLine || ''} ${cs.textDecoration || ''}`
  if (deco.includes('underline')) s.underline = true
  if (deco.includes('line-through')) s.strike = true
  if (cs.fontFamily && /mono|consolas|courier/i.test(cs.fontFamily)) s.inlineCode = true
  return s
}

function sameStyle(a: Run, b: Run): boolean {
  return (
    !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike && !!a.inlineCode === !!b.inlineCode && (a.link || '') === (b.link || '')
  )
}

function normalizeRuns(runs: Run[]): Run[] {
  const merged: Run[] = []
  for (const r of runs) {
    if (!r.text) continue
    const prev = merged[merged.length - 1]
    if (prev && sameStyle(prev, r)) prev.text += r.text
    else merged.push({ ...r })
  }
  while (merged.length && !merged[0].text.trim()) merged.shift()
  while (merged.length && !merged[merged.length - 1].text.trim()) merged.pop()
  if (merged.length) {
    merged[0].text = merged[0].text.replace(/^\s+/, '')
    merged[merged.length - 1].text = merged[merged.length - 1].text.replace(/\s+$/, '')
  }
  return merged.filter((r) => r.text.length > 0)
}

/** 收集一个元素内部的全部行内文本（忽略块级语义，用于标题/段落/列表项/引用） */
function collectInline(root: HTMLElement, baseStyle: FeishuRunStyle, out: Run[], depth = 0): void {
  if (depth > 30) return
  const rec = (node: Node, style: FeishuRunStyle) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = cleanText(node.textContent || '')
      if (t) out.push({ ...style, text: t })
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (SKIP_TAGS.has(el.tagName)) return
    if (el.getAttribute('aria-hidden') === 'true' || el.style.display === 'none') return
    if (el.tagName === 'BR') {
      out.push({ ...style, text: '\n' })
      return
    }
    if (el.tagName === 'UL' || el.tagName === 'OL') return // 嵌套列表单独处理
    const next = mergeRunStyle(style, el)
    for (const child of Array.from(el.childNodes)) rec(child, next)
  }
  for (const child of Array.from(root.childNodes)) rec(child, baseStyle)
}

function runsToElements(runs: Run[]): Record<string, unknown>[] {
  return runs.map((r) => {
    const style: Record<string, unknown> = {}
    if (r.bold) style.bold = true
    if (r.italic) style.italic = true
    if (r.underline) style.underline = true
    if (r.strike) style.strikethrough = true
    if (r.inlineCode) style.inline_code = true
    if (r.link) style.link = { url: r.link }
    const textRun: Record<string, unknown> = { content: r.text }
    if (Object.keys(style).length) textRun.text_element_style = style
    return { text_run: textRun }
  })
}

function textBlock(type: number, runs: Run[], align?: number): FeishuBlock | null {
  const norm = normalizeRuns(runs)
  if (!norm.length) return null
  const field = TEXT_FIELD[type] || 'text'
  const payload: Record<string, unknown> = { elements: runsToElements(norm) }
  if (align) payload.style = { align }
  return { block_type: type, [field]: payload }
}

function alignOf(el: HTMLElement): number | undefined {
  const a = el.style.textAlign
  if (a === 'center') return 2
  if (a === 'right' || a === 'end') return 3
  return undefined
}

/** 将文章 HTML 转换为飞书 docx blocks（以及从 h1 提取的标题） */
export function htmlToFeishuBlocks(html: string, fallbackTitle?: string): { title: string; blocks: FeishuBlock[] } {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const blocks: FeishuBlock[] = []
  let title = ''
  let pending: Run[] = []
  let pendingAlign: number | undefined
  let quoteDepth = 0

  const flush = () => {
    const runs = normalizeRuns(pending)
    pending = []
    const align = pendingAlign
    pendingAlign = undefined
    if (!runs.length) return
    const type = quoteDepth > 0 ? 15 : 2
    const b = textBlock(type, runs, align)
    if (b) blocks.push(b)
  }

  const pushPlain = (type: number, el: HTMLElement, base: FeishuRunStyle) => {
    const runs: Run[] = []
    collectInline(el, base, runs)
    const b = textBlock(type, runs, alignOf(el))
    if (b) blocks.push(b)
  }

  const walkList = (list: HTMLElement, base: FeishuRunStyle) => {
    const ordered = list.tagName === 'OL'
    for (const li of Array.from(list.children)) {
      if (li.tagName !== 'LI') continue
      const liEl = li as HTMLElement
      const liBase = mergeRunStyle(base, liEl)
      const runs: Run[] = []
      for (const child of Array.from(liEl.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          const t = (child as HTMLElement).tagName
          if (t === 'UL' || t === 'OL') continue
          if (SKIP_TAGS.has(t)) continue
          const el = child as HTMLElement
          if (el.tagName === 'P' || el.tagName === 'DIV') {
            collectInline(el, mergeRunStyle(liBase, el), runs)
            runs.push({ ...liBase, text: '\n' })
          } else {
            collectInline(el.parentElement === liEl ? el : el, liBase, runs)
          }
        } else if (child.nodeType === Node.TEXT_NODE) {
          const t = cleanText(child.textContent || '')
          if (t) runs.push({ ...liBase, text: t })
        }
      }
      const b = textBlock(ordered ? 13 : 12, runs, alignOf(liEl))
      if (b) blocks.push(b)
      for (const child of Array.from(liEl.children)) {
        if (child.tagName === 'UL' || child.tagName === 'OL') walkList(child as HTMLElement, liBase)
      }
    }
  }

  const walk = (node: Node, style: FeishuRunStyle) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = cleanText(node.textContent || '')
      if (t.trim()) pending.push({ ...style, text: t })
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const tag = el.tagName
    if (SKIP_TAGS.has(tag)) return
    if (el.getAttribute('aria-hidden') === 'true' || el.style.display === 'none') return
    if (tag === 'BR') {
      pending.push({ ...style, text: '\n' })
      return
    }
    const nextStyle = mergeRunStyle(style, el)

    if (/^H[1-6]$/.test(tag)) {
      flush()
      const level = parseInt(tag[1], 10)
      const type = Math.min(11, 2 + level) // h1→3 ... h6→8
      const runs: Run[] = []
      collectInline(el, nextStyle, runs)
      const b = textBlock(type, runs, alignOf(el))
      if (b) blocks.push(b)
      if (tag === 'H1' && !title) {
        const t = runs.map((r) => r.text).join('').trim()
        if (t) title = t.slice(0, 100)
      }
      return
    }
    if (tag === 'P') {
      flush()
      const runs: Run[] = []
      collectInline(el, nextStyle, runs)
      const b = textBlock(quoteDepth > 0 ? 15 : 2, runs, alignOf(el))
      if (b) blocks.push(b)
      return
    }
    if (tag === 'HR') {
      flush()
      blocks.push({ block_type: 22, divider: {} })
      return
    }
    if (tag === 'IMG') {
      const src = el.getAttribute('src') || ''
      if (!src) return
      flush()
      blocks.push({ block_type: 27, image: {}, __image: { src, alt: el.getAttribute('alt') || undefined } })
      return
    }
    if (tag === 'PRE') {
      flush()
      const code = cleanText(el.textContent || '').replace(/^\n+|\n+$/g, '')
      if (code) {
        blocks.push({
          block_type: 14,
          code: { elements: [{ text_run: { content: code } }], style: { language: 1 } },
        })
      }
      return
    }
    if (tag === 'BLOCKQUOTE') {
      flush()
      quoteDepth++
      const childEls = Array.from(el.children)
      if (!childEls.length) {
        const runs: Run[] = []
        collectInline(el, nextStyle, runs)
        const b = textBlock(15, runs, alignOf(el))
        if (b) blocks.push(b)
      } else {
        for (const child of Array.from(el.childNodes)) walk(child, nextStyle)
      }
      flush()
      quoteDepth--
      return
    }
    if (tag === 'UL' || tag === 'OL') {
      flush()
      walkList(el, nextStyle)
      return
    }
    if (tag === 'TABLE') {
      flush()
      for (const tr of Array.from(el.querySelectorAll('tr'))) {
        const cells = Array.from(tr.children).map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim())
        if (!cells.some(Boolean)) continue
        const b = textBlock(2, [{ ...style, text: cells.join('  |  ') }])
        if (b) blocks.push(b)
      }
      return
    }
    if (CONTAINER_TAGS.has(tag)) {
      flush()
      const isCentered = alignOf(el)
      if (isCentered) pendingAlign = isCentered
      for (const child of Array.from(el.childNodes)) walk(child, nextStyle)
      flush()
      return
    }
    // 行内元素（span / a / strong / code 等）
    const runs: Run[] = []
    collectInline(el, style, runs)
    pending.push(...runs)
  }

  walk(doc.body, {})
  flush()

  const finalTitle = (title || fallbackTitle || 'EditorUG 文档').slice(0, 100)
  return { title: finalTitle, blocks }
}
