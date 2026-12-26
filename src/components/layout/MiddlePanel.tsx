import { useEffect, useRef, useState, useCallback } from "react"
import { useEditorStore } from "../../store/useEditorStore"
import { useSettingsStore } from "../../store/useSettingsStore"
import { useThemeStore } from "../../store/useThemeStore"
import { loadThemeComponentLibrary, loadCommonComponents, loadSkillInstructions } from "../../lib/themes/builtin"
import { streamChat } from "../../lib/llm/client"
import { buildTypesetPrompt } from "../../lib/llm/promptBuilder"
import { getProvider } from "../../lib/llm/providers"
import { validateHtml } from "../../lib/validation/htmlValidator"
import { useHistoryStore } from "../../store/useHistoryStore"
import { uploadImage } from "../../lib/storage/imgUpload"
import { getSecret } from "../../lib/storage/crypto"
import { ImgbbPrompt } from "../editor/ImgbbPrompt"
import { EditorMd } from "../editor/EditorMd"

/** 遮罩：避免用户误操作时闪一下的占位 */
export function MiddlePanel() {
  const markdown = useEditorStore((s) => s.markdown)
  const setMarkdown = useEditorStore((s) => s.setMarkdown)
  const richTextHtml = useEditorStore((s) => s.richTextHtml)
  const generatedHtml = useEditorStore((s) => s.generatedHtml)
  const setGeneratedHtml = useEditorStore((s) => s.setGeneratedHtml)
  const setStreamStatus = useEditorStore((s) => s.setStreamStatus)
  const setValidationResult = useEditorStore((s) => s.setValidationResult)
  const setClearConfirmOpen = useEditorStore((s) => s.setClearConfirmOpen)
  const streamStatus = useEditorStore((s) => s.streamStatus)
  const streamProgress = useEditorStore((s) => s.streamProgress)

  const selectedThemeId = useThemeStore((s) => s.selectedThemeId)
  const getAllThemes = useThemeStore((s) => s.getAllThemes)
  const getHtmlRenderConfig = useSettingsStore((s) => s.getHtmlRenderConfig)
  const [dotCount, setDotCount] = useState(0)
  const [mdUploading, setMdUploading] = useState(false)
  const [showMdImgbbPrompt, setShowMdImgbbPrompt] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const insertImageRef = useRef<((md: string) => void) | null>(null)

  useEffect(() => {
    if (streamStatus !== "streaming") { setDotCount(0); return }
    const timer = setInterval(() => setDotCount((n) => (n + 1) % 4), 500)
    return () => clearInterval(timer)
  }, [streamStatus])

  const handleTypeset = async () => {
    try {
      if (!markdown.trim()) return

      const config = getHtmlRenderConfig()
      if (!config) {
        useSettingsStore.getState().setShowApiKeyDialog(true)
        return
      }

      const provider = getProvider(config.providerId)
      if (!provider) return

      const allThemes = getAllThemes()
      if (!Array.isArray(allThemes) || allThemes.length === 0) {
        setStreamStatus("error", "主题列表为空，请刷新页面后重试")
        return
      }

      const theme = allThemes.find((t) => t && t.id === selectedThemeId)
      if (!theme || typeof theme.name !== "string") {
        setStreamStatus("error", `未找到选中主题 (id: ${selectedThemeId})，请刷新后重试`)
        return
      }

      setStreamStatus("streaming", "加载主题组件库...")
      setValidationResult(null)
      setGeneratedHtml("")

      let themeLib: string
      if (!theme.isBuiltin && "componentLibrary" in theme && (theme as any).componentLibrary) {
        themeLib = (theme as any).componentLibrary
      } else {
        themeLib = await loadThemeComponentLibrary(theme.componentFile)
      }

      const [commonLib, skillCore] = await Promise.all([
        loadCommonComponents(),
        loadSkillInstructions(),
      ])

      setStreamStatus("streaming", "构建提示词...")

      const { messages } = await buildTypesetPrompt(
        markdown,
        theme,
        themeLib,
        commonLib,
        skillCore,
      )

      setStreamStatus("streaming", "渲染中，点击可中断渲染")

      const controller = new AbortController()
      abortRef.current = controller

      let fullHtml = ""
      await streamChat(
        provider,
        config,
        messages as Parameters<typeof streamChat>[2],
        {
          onToken: (token) => {
            fullHtml += token
            setStreamStatus("streaming", "渲染中，点击可中断渲染")
            setGeneratedHtml(fullHtml)
          },
          onDone: (finalHtml, finishReason) => {
            const cleanHtml = ensureTrailingLineBreak(ensureSpanLeaf(removeUnsupportedWechatCss(fixHalfWidthPunctuation(replaceDatePlaceholders(stripOpeningChitchat(extractHtml(replaceDivWithSection(finalHtml))))))))
            setGeneratedHtml(cleanHtml)

            const result = validateHtml(cleanHtml)
            setValidationResult(result)

            // 自动保存到排版历史
            if (result.passed) {
              useHistoryStore.getState().addRecord({
                title: markdown.split('\n').find(l => l.trim().startsWith('# '))?.replace(/# /, '').trim() || markdown.slice(0, 40).trim() || '无标题',
                html: cleanHtml,
                themeId: selectedThemeId,
                themeName: theme.name,
                themeColor: theme.color,
              })
            }

            if (finishReason === "length") {
              setStreamStatus(
                "error",
                "内容被模型截断（达到 max_tokens 上限）。建议：1) 缩短文章；2) 换用输出上限更高的模型；3) 分段排版",
              )
            } else if (result.errors.length > 0) {
              setStreamStatus("error", `校验失败: ${result.errors[0].message}`)
            } else {
              setStreamStatus("done", `完成 · ${result.spanLeafCount} span leaf · ${result.errors.length} ERROR · ${result.warnings.length} WARNING`)
            }
          },
          onError: (err) => {
            if (err.message.startsWith('余额不足:')) {
              const providerName = err.message.split(':')[1]
              useSettingsStore.getState().setShowBalanceAlert(true, providerName)
            } else if (err.message.startsWith('密钥无效:')) {
              const providerName = err.message.split(':')[1]
              useSettingsStore.getState().setShowBalanceAlert(true, `密钥无效:${providerName}`)
            }
            setStreamStatus("error", err.message)
          },
        },
        controller.signal,
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setStreamStatus("error", `排版失败: ${msg}`)
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    setStreamStatus("idle", "")
  }

  const handleUploadRequest = useCallback((insert: (md: string) => void) => {
    if (!getSecret('imgbb_api_key')) {
      setShowMdImgbbPrompt(true)
      return
    }
    insertImageRef.current = insert
    fileInputRef.current?.click()
  }, [])

  const handleFileChosen = (file: File) => {
    setMdUploading(true)
    uploadImage(
      file,
      (url) => {
        insertImageRef.current?.(`\n![](${url})\n`)
      },
      (msg) => { alert(msg) },
    ).finally(() => {
      setMdUploading(false)
      insertImageRef.current = null
    })
  }

  const charCount = markdown.replace(/\s/g, '').length
  const hasAnyContent = !!(richTextHtml || markdown || generatedHtml)

  return (
    <section className="panel min-w-0 flex-1">
      <div className="panel-header">
        <span className="panel-title">
          <span className="panel-title-mark" />
          Markdown 编辑
          <span className="ml-1 hidden items-center gap-1 text-[11px] font-normal md:inline-flex" style={{ color: "var(--app-text-tertiary)" }}>
            · {charCount} 字
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setClearConfirmOpen(true)}
            disabled={!hasAnyContent}
            className="icon-btn"
            title="清空全部内容"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6" /></svg>
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <EditorMd
          value={markdown}
          onChange={setMarkdown}
          onImageUploadRequest={handleUploadRequest}
          placeholder={"# 文章标题\n\n在这里输入或粘贴 Markdown 文章…\n\n## 章节标题\n\n正文内容"}
        />
        {mdUploading && (
          <div className="pointer-events-none absolute right-4 top-12 z-10 flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-sm"
            style={{ borderColor: "var(--app-border)", background: "var(--app-surface)" }}>
            <svg className="h-3.5 w-3.5 animate-spin" style={{ color: "var(--app-accent)" }} viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
              <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            <span className="text-[11px]" style={{ color: "var(--app-text-secondary)" }}>图片上传中</span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3" style={{ borderTop: "1px solid var(--app-border)", background: "linear-gradient(180deg, #ffffff, #f9fbff)" }}>
        <div className="min-w-0 flex-1">
          {streamStatus === "streaming" ? (
            <span className="flex items-center gap-2 truncate text-[11px] font-medium" style={{ color: "var(--app-accent)" }}>
              <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: "var(--app-accent)" }} />
              {streamProgress || "正在渲染"}{'.'.repeat(dotCount)}
            </span>
          ) : streamStatus === "error" ? (
            <span className="line-clamp-2 text-[11px] leading-relaxed text-rose-600">{streamProgress}</span>
          ) : (
            <span className="hidden items-center gap-1.5 truncate text-[11px] sm:flex" style={{ color: "var(--app-text-tertiary)" }}>
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m5-2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
              写完点击右侧按钮，AI 按主题生成公众号排版
            </span>
          )}
        </div>
        {streamStatus === "streaming" ? (
          <button
            onClick={handleStop}
            className="btn min-w-[148px] shrink-0 text-white"
            style={{ background: "linear-gradient(180deg, #f92a4d, var(--app-accent-red))", boxShadow: "0 6px 14px -8px rgba(231,20,56,.7)" }}
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
            中断渲染
          </button>
        ) : (
          <button
            onClick={handleTypeset}
            disabled={!markdown.trim()}
            className="btn btn-primary min-w-[148px] shrink-0"
          >
            排版渲染
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m0 0l-6-6m6 6l-6 6" /></svg>
          </button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) { handleFileChosen(f); e.target.value = '' } }}
      />
      <ImgbbPrompt show={showMdImgbbPrompt} onClose={() => setShowMdImgbbPrompt(false)} />
    </section>
  )
}

/** 裁剪 HTML 字符串，只保留第一个真实标签到最后一个闭合标签之间的内容，
 *  同时剥离 HTML 注释（元信息等，程序内部解析用，不显示在最终渲染里） */
function stripNonHtmlEdges(html: string): string {
  let clean = html.replace(/<!--[\s\S]*?-->/g, '').trim()
  const firstTagIdx = clean.search(/<[a-zA-Z][^>]*>/)
  if (firstTagIdx === -1) return clean
  const lastClose = clean.match(/<\/[a-zA-Z][^>]*>\s*$/)
  const endIdx = lastClose ? (lastClose.index ?? 0) + lastClose[0].length : clean.lastIndexOf('>')
  if (endIdx <= firstTagIdx) return clean
  return clean.substring(firstTagIdx, endIdx).trim()
}

function extractHtml(text: string): string {
  let cleaned = text.trim()
  if (!cleaned) return ''

  // 优先收集所有 ```html 代码块：模型常把说明文字放在围栏外，
  // 只取围栏内的 HTML，避免开头/结尾混入"提示词/思考内容"
  const htmlFences: string[] = []
  const fenceRe = /```html\s*\n?([\s\S]*?)```/gi
  let m: RegExpExecArray | null
  while ((m = fenceRe.exec(cleaned)) !== null) {
    const c = m[1].trim()
    if (c) htmlFences.push(c)
  }
  if (htmlFences.length > 0) {
    cleaned = htmlFences.join('\n\n')
  } else {
    const firstFence = cleaned.indexOf("```")
    const lastFence = cleaned.lastIndexOf("```")
    if (firstFence !== -1) {
      if (firstFence === lastFence) {
        cleaned = cleaned.substring(lastFence + 3).trim()
      } else {
        cleaned = cleaned.substring(firstFence + 3, lastFence).trim()
      }
      cleaned = cleaned.replace(/^[a-zA-Z#]+\n?/, '').trim()
    }
  }

  const bodyMatch = cleaned.match(/<body[^>]*>([\s\S]*)<\/body>/i)
  if (bodyMatch) return stripNonHtmlEdges(bodyMatch[1].trim())

  const firstSection = cleaned.indexOf('<section')
  const lastSectionEnd = cleaned.lastIndexOf('</section>')
  if (firstSection !== -1 && lastSectionEnd !== -1) {
    return stripNonHtmlEdges(cleaned.substring(firstSection, lastSectionEnd + '</section>'.length))
  }

  if (/<[\w]+[^>]*>/.test(cleaned)) {
    return stripNonHtmlEdges(cleaned)
  }

  return cleaned
}

function replaceDatePlaceholders(html: string): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  const today = `${year}年${month}月${day}日`
  const todayShort = `${year}/${month}/${day}`

  return html
    .replace(/\{\{日期\}\}/g, today)
    .replace(/\{\{日期短\}\}/g, todayShort)
    .replace(/\{\{年份\}\}/g, String(year))
    .replace(/\{\{月份\}\}/g, `${year}年${month}月`)
    .replace(/\{\{DATE\}\}/g, today)
    .replace(/\{\{month\}\}/g, `${year}年${month}月`)
}

function replaceDivWithSection(html: string): string {
  return html
    .replace(/<div(\s[^>]*)?>/gi, (match, attrs) => attrs ? `<section${attrs}>` : '<section>')
    .replace(/<\/div>/gi, '</section>')
}

/** 去除微信不支持的 CSS 属性，防止布局在微信编辑器中崩溃 */
function removeUnsupportedWechatCss(html: string): string {
  return html
    .replace(/\sid\s*=\s*["'][^"']*["']/gi, '')
    .replace(/\sclass\s*=\s*["'][^"']*["']/gi, '')
    .replace(/(style="[^"]*?)position\s*:\s*absolute\s*;?/gi, (m, prefix: string) =>
      prefix + (/(?:^|;)\s*(left|top|width|height)\s*:/.test(prefix) ? 'display:inline-block;' : '')
    )
    .replace(/position\s*:\s*(fixed|sticky)\s*;?/gi, '')
    .replace(/float\s*:\s*(left|right|none|inline-start|inline-end)\s*;?/gi, '')
    .replace(/overflow-x:\s*auto;?/gi, '')
    .replace(/overflow-y:\s*auto;?/gi, '')
    .replace(/\s*overflow:\s*auto\s*;?/gi, ' ')
    .replace(/overflow-x:\s*scroll;?/gi, (match) =>
      match.includes('white-space:nowrap') ? match : match.replace('scroll', 'scroll;white-space:nowrap')
    )
}

const CHITCHAT_OPENERS = /^(好的|好嘞|收到|没问题|可以，|我来帮你|我帮你|让我来|让我帮你|我来|我将|我这就|以下是根据|以下为|以下是|下面是根据|这是根据|这是排版|根据你的|根据您|已为你|为你排版|正在为你|现在开始)/
const CHITCHAT_TASKS = /(排版|渲染|生成|转换|HTML|公众号|样式|主题)/
const CHITCHAT_CLOSERS = /^(以上就是|以上是|以上为|希望你喜欢|希望有帮助|如果觉得有用|如果对你有|谢谢阅读|感谢阅读|欢迎点赞|欢迎关注)/

function isChitchatText(text: string): boolean {
  const t = text.trim()
  if (!t || t.length > 120) return false
  if (CHITCHAT_CLOSERS.test(t)) return true
  return CHITCHAT_OPENERS.test(t) && CHITCHAT_TASKS.test(t)
}

/** 剥离模型在正文开头/结尾输出的寒暄、说明文字 */
function stripOpeningChitchat(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html")
    const body = doc.body

    const topChildren = Array.from(body.childNodes).filter(
      (n) => n.nodeType === Node.ELEMENT_NODE || (n.textContent || "").trim()
    )
    const target = topChildren[0] && topChildren[0].nodeType === Node.ELEMENT_NODE
      ? (topChildren[0] as HTMLElement)
      : (body as HTMLElement)

    let removedStart = 0
    for (const child of Array.from(target.childNodes)) {
      const text = (child.textContent || "").trim()
      if (!text) continue
      if (isChitchatText(text) && removedStart < 2) {
        target.removeChild(child)
        removedStart++
        continue
      }
      break
    }

    let removedTail = false
    const tailChildren = Array.from(target.childNodes).reverse()
    for (const child of tailChildren) {
      const text = (child.textContent || "").trim()
      if (!text) continue
      if (CHITCHAT_CLOSERS.test(text)) {
        target.removeChild(child)
        removedTail = true
        break
      }
      break
    }

    if (removedStart === 0 && !removedTail) return html

    return doc.body.innerHTML
  } catch {
    return html
  }
}

/** 修正正文中的半角标点为全角（仅处理文本节点，不碰 HTML 属性） */
function fixHalfWidthPunctuation(html: string): string {
  let result = ""
  let inTag = false
  let inCode = false
  let buffer = ""

  for (let i = 0; i < html.length; i++) {
    const ch = html[i]

    if (ch === "<") {
      if (buffer && !inCode) {
        result += fixTextPunctuation(buffer)
      } else {
        result += buffer
      }
      buffer = ""
      inTag = true
      result += ch
      continue
    }

    if (ch === ">") {
      result += ch
      inTag = false
      if (result.endsWith('<code>') || result.endsWith('<pre>') || result.endsWith('<span style="font-family:monospace') || result.endsWith('</code>') || result.endsWith('</pre>')) {
        inCode = !inCode
      }
      continue
    }

    if (inTag) {
      result += ch
    } else {
      buffer += ch
    }
  }

  if (buffer) {
    result += (inCode ? buffer : fixTextPunctuation(buffer))
  }

  return result
}

function fixTextPunctuation(text: string): string {
  text = text.replace(/\.\.\./g, "\u2026")
  let result = ""
  let quoteCount = 0
  for (const ch of text) {
    if (ch === '"') {
      quoteCount++
      result += quoteCount % 2 === 1 ? "\u201C" : "\u201D"
    } else if (ch === "'") {
      result += "\u2018"
    } else if (ch === "," && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF0C"
    } else if (ch === "." && /[\u4e00-\u9fff]/.test(result.slice(-1))) {
      result += "\u3002"
    } else if (ch === "?" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF1F"
    } else if (ch === "!" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF01"
    } else if (ch === ":" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF1A"
    } else if (ch === ";" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF1B"
    } else if (ch === "(" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF08"
    } else if (ch === ")" && /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(result.slice(-1))) {
      result += "\uFF09"
    } else {
      result += ch
    }
  }
  return result
}

function ensureSpanLeaf(html: string) {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html")
    // 1. 展开含元素子节点的非法 leaf（微信要求 leaf 内只能有纯文本）
    const leafSpans = doc.body.querySelectorAll('span[leaf]')
    for (let i = leafSpans.length - 1; i >= 0; i--) {
      const ls = leafSpans[i]
      let hasRealElement = false
      for (let j = 0; j < ls.childNodes.length; j++) {
        const c = ls.childNodes[j]
        if (c.nodeType === Node.ELEMENT_NODE && c.nodeName !== 'BR') { hasRealElement = true; break }
      }
      if (!hasRealElement || !ls.parentNode) continue
      const parent = ls.parentNode
      while (ls.firstChild) parent.insertBefore(ls.firstChild, ls)
      parent.removeChild(ls)
    }
    // 2. 文本节点包 leaf
    const walk = document.createTreeWalker(doc.body, 4)
    const nodes: Node[] = []
    while (walk.nextNode()) nodes.push(walk.currentNode)
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]
      const txt = (n.textContent || "").trim()
      if (!txt || !n.parentElement) continue
      if (n.parentElement.tagName === "SPAN" && n.parentElement.hasAttribute("leaf")) continue
      const s = doc.createElement("span")
      s.setAttribute("leaf", "")
      s.textContent = n.textContent
      n.parentElement.replaceChild(s, n)
    }
    return doc.body.innerHTML
  } catch (e) { return html }
}

function ensureTrailingLineBreak(html: string): string {
  return html.replace(/(<br\s*\/?>\s*)*<\/section>\s*$/i, '<br></section>')
}
