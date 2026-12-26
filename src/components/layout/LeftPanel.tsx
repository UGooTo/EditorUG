import { useEditorStore } from "../../store/useEditorStore"
import { useSettingsStore } from "../../store/useSettingsStore"
import { RichTextEditor } from "../editor/RichTextEditor"
import { htmlToMarkdown } from "../../lib/markdown/turndown"
import { useState, useRef, useEffect, type CSSProperties } from "react"
import { streamChat, generateImage } from "../../lib/llm/client"
import { getProvider } from "../../lib/llm/providers"
import { uploadImage } from "../../lib/storage/imgUpload"

/** data URL 图片转 File（用于把 AI 生成的 base64 图转存图床） */
function dataUrlToFile(dataUrl: string, filename = "ai-image.png"): File {
  const [meta, b64] = dataUrl.split(",")
  const mime = meta.match(/data:(.*?);/)?.[1] || "image/png"
  const bin = atob(b64)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new File([arr], filename, { type: mime })
}

function countChars(html: string): number {
  return countContentChars(html)
}

function countContentChars(text: string): number {
  return text
    .replace(/<[^>]+>/g, '')   // 去 HTML 标签
    .replace(/&nbsp;/g, ' ')    // 空格占位
    .replace(/&amp;/g, ' ')     // & 符号
    .replace(/&lt;/g, ' ')      // < 符号
    .replace(/&gt;/g, ' ')      // > 符号
    .replace(/\s+/g, '')        // 去空白
    .length
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function LeftPanel({ style }: { style?: CSSProperties }) {
  const richTextHtml = useEditorStore((s) => s.richTextHtml)
  const markdown = useEditorStore((s) => s.markdown)
  const generatedHtml = useEditorStore((s) => s.generatedHtml)
  const setMarkdown = useEditorStore((s) => s.setMarkdown)
  const setAiGeneratedContent = useEditorStore((s) => s.setAiGeneratedContent)
  const getHtmlRenderConfig = useSettingsStore((s) => s.getHtmlRenderConfig)
  const getImageGenConfig = useSettingsStore((s) => s.getImageGenConfig)
  const setLeftPanelOpen = useEditorStore((s) => s.setLeftPanelOpen)
  const setClearConfirmOpen = useEditorStore((s) => s.setClearConfirmOpen)
  const appendImage = useEditorStore((s) => s.appendImage)
  const setShowApiKeyDialog = useSettingsStore((s) => s.setShowApiKeyDialog)
  const imgbbKey = useSettingsStore((s) => s.imgbbKey)
  const showImgbbDialog = useSettingsStore((s) => s.showImgbbDialog)
  const setShowImgbbDialog = useSettingsStore((s) => s.setShowImgbbDialog)


  const [prompt, setPrompt] = useState(() => localStorage.getItem('gzh_prompt_draft') || "")
  const [aiMode, setAiMode] = useState<'text' | 'image'>('text')
  const [imgUrl, setImgUrl] = useState("")
  const [imgMsg, setImgMsg] = useState("")
  const [imgInserted, setImgInserted] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [genProgress, setGenProgress] = useState("")
  const [dotCount, setDotCount] = useState(0)
  const [converted, setConverted] = useState(false)
  const [reasoningText, setReasoningText] = useState("")
  const abortRef = useRef<AbortController | null>(null)
  const streamBufferRef = useRef("")
  const streamCountRef = useRef(0)

  // 提示词实时保存
  useEffect(() => {
    localStorage.setItem('gzh_prompt_draft', prompt)
  }, [prompt])

  // 生成中动态循环显示 . → .. → ...
  useEffect(() => {
    if (!generating) {
      setDotCount(0)
      return
    }
    const timer = setInterval(() => {
      setDotCount((prev) => (prev + 1) % 4)
    }, 500)
    return () => clearInterval(timer)
  }, [generating])

  const handleConvert = () => {
    if (richTextHtml) {
      const md = htmlToMarkdown(richTextHtml)
      setMarkdown(md)
      setConverted(true)
      window.setTimeout(() => setConverted(false), 1500)
    }
  }

  const handleStop = () => {
    abortRef.current?.abort()
    setGenerating(false)
    setGenProgress("")
  }

  const handleGenerate = async () => {
    if (!prompt.trim()) return

    const config = getHtmlRenderConfig()
    if (!config) {
      setShowApiKeyDialog(true)
      return
    }

    const provider = getProvider(config.providerId)
    if (!provider) return

    setGenerating(true)
    setGenProgress("准备")
    setReasoningText("")
    setAiGeneratedContent("")
    streamBufferRef.current = ""
    streamCountRef.current = 0

    const controller = new AbortController()
    abortRef.current = controller

    try {
      let fullText = ""
      await streamChat(
        provider,
        config,
        [
          {
            role: "system",
            content: `你是一个专业的公众号文章写手。根据用户的提示词，创作最好的公众号文章。
发挥你的全部能力：深度分析、生动案例、数据支撑、引人入胜的表达。

输出要求：使用基础的 HTML 排版——段落用 <p>、小标题用 <h2>/<h3>、重点加粗用 <strong>、引文用 <blockquote>、列表用 <ul>/<ol>。样式内联。直接输出 HTML 正文片段。`,
          },
          { role: "user", content: prompt.trim() },
        ],
        {
          onReasoning: (token) => {
            streamBufferRef.current += token
            setReasoningText(streamBufferRef.current)
            setGenProgress(`思考中`)
          },
          onReasoningEnd: () => {
            streamBufferRef.current = ""
            streamCountRef.current = 0
            setReasoningText("")
            setAiGeneratedContent('<p style="color:#9CA3AF;font-size:10px;">正在生成正文...</p>')
            setAiGeneratedContent('<p style="color:#9CA3AF;font-size:10px;">正在生成正文...</p>')
            setGenProgress("生成正文")
          },
          onToken: (token) => {
            fullText += token
            // 每收到 3 个 token 更新一次编辑器，让用户实时看到内容在填充
            streamBufferRef.current += token
            streamCountRef.current++
            if (streamCountRef.current % 3 === 0) {
              // 提取干净的 HTML 预览
              let preview = streamBufferRef.current.trim()
              const bodyMatch = preview.match(/<body[^>]*>([\s\S]*)<\/body>/i)
              if (bodyMatch) preview = bodyMatch[1].trim()
              preview = preview.replace(/^```[\s\S]*?\n/, "").replace(/\n```\s*$/, "").trim()
              if (preview) {
                setAiGeneratedContent(preview)
              }
            }
            setGenProgress(`生成正文`)
          },
          onDone: (finalText) => {
            let html = finalText.trim()
            const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)
            if (bodyMatch) html = bodyMatch[1].trim()
            html = html.replace(/^```[\s\S]*?\n/, "").replace(/\n```\s*$/, "").trim()

            setAiGeneratedContent(html)
            setGenerating(false)
            setGenProgress("")
          },
          onError: (err) => {
            if (err.message.startsWith('余额不足:')) {
              const providerName = err.message.split(':')[1]
              useSettingsStore.getState().setShowBalanceAlert(true, providerName)
              setGenerating(false)
              setGenProgress("")
            } else if (err.message.startsWith('密钥无效:')) {
              const providerName = err.message.split(':')[1]
              useSettingsStore.getState().setShowBalanceAlert(true, `密钥无效:${providerName}`)
              setGenerating(false)
              setGenProgress("")
            } else {
              setGenProgress(`失败: ${err.message}`)
              setGenerating(false)
            }
          },
        },
        controller.signal,
        { disableThinking: false },
      )
    } catch (e) {
      setGenProgress(e instanceof Error ? e.message : "生成失败")
      setGenerating(false)
    }
  }

  /** AI 配图：调用鱼骨API 生图模型，生成后可插入文章 */
  const handleGenerateImage = async () => {
    if (!prompt.trim()) return

    const settings = useSettingsStore.getState()
    if (!settings.apiKey) {
      setShowApiKeyDialog(true)
      return
    }
    // 生图模型必须从模型库中显式选择，避免误用对话模型导致出图失败
    if (!settings.imageModelId) {
      setImgMsg("尚未选择生图模型：请点右上角「配置 API」→「拉取模型库」，在「生图模型」下拉中选择一个生图模型")
      setShowApiKeyDialog(true)
      return
    }
    const config = getImageGenConfig()
    if (!config) {
      setShowApiKeyDialog(true)
      return
    }
    const provider = getProvider(config.providerId)
    if (!provider) return

    setGenerating(true)
    setGenProgress("生成配图")
    setImgUrl("")
    setImgMsg("")
    setImgInserted(false)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      let url = await generateImage(provider, config, prompt.trim(), { signal: controller.signal })
      // b64 结果转存图床（若已配置），避免超长 data URL 拖垮文章存储
      if (url.startsWith("data:")) {
        if (imgbbKey) {
          setGenProgress("转存图床")
          try {
            const file = dataUrlToFile(url)
            url = await new Promise<string>((resolve, reject) =>
              uploadImage(file, resolve, (m) => reject(new Error(m))),
            )
          } catch {
            // 转存失败不阻塞，直接使用 data URL
          }
        } else {
          setImgMsg("生图接口返回的是 base64 图片，将以内嵌方式插入（建议配置 ImgBB 图床获得外链）")
        }
      }
      setImgUrl(url)
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        // 用户主动停止
      } else if (e instanceof Error && (e.message.startsWith("余额不足:") || e.message.startsWith("密钥无效:"))) {
        useSettingsStore.getState().setShowBalanceAlert(true, e.message)
      } else {
        setImgMsg(`生图失败: ${e instanceof Error ? e.message : "未知错误"}`)
      }
    } finally {
      setGenerating(false)
      setGenProgress("")
    }
  }

  const handleInsertImage = () => {
    if (!imgUrl) return
    appendImage(imgUrl)
    setImgInserted(true)
    window.setTimeout(() => setImgInserted(false), 1500)
  }

  return (
    <aside className="panel min-w-0 shrink-0" style={style}>
      <div className="panel-header">
        <span className="panel-title">
          <span className="panel-title-mark-red" />
          文案内容
          <span className="ml-1 text-[11px] font-normal" style={{ color: "var(--app-text-tertiary)" }}>
            {richTextHtml ? `${countChars(richTextHtml)} 字` : "编辑原文"}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setShowImgbbDialog(true)}
            className="flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[11px] font-medium"
            style={
              imgbbKey
                ? { borderColor: "rgba(30,64,175,0.22)", background: "var(--app-accent-light)", color: "var(--app-accent-text)" }
                : { borderColor: "var(--app-border)", background: "var(--app-surface)", color: "var(--app-text-secondary)" }
            }
            title="图床配置"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" /></svg>
            {imgbbKey ? "图床已配置" : "配置图床"}
          </button>
          <button
            onClick={() => setClearConfirmOpen(true)}
            disabled={!richTextHtml && !markdown && !generatedHtml}
            className="icon-btn"
            title="清空全部内容"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6" /></svg>
          </button>
          <button
            onClick={() => setLeftPanelOpen(false)}
            className="icon-btn"
            title="收起左侧面板"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M20 4v16M15 5l-7 7 7 7" /></svg>
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <RichTextEditor />
        {reasoningText && (
          <div className="absolute inset-0 z-10 overflow-y-auto px-4 py-3" style={{ background: "rgba(255,255,255,0.96)" }}>
            <pre className="m-0 whitespace-pre-wrap text-[10px] leading-relaxed text-gray-400" style={{ fontFamily: "inherit" }}>
              {reasoningText}
            </pre>
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pt-2.5">
        <button
          onClick={handleConvert}
          disabled={!richTextHtml}
          className="btn w-full"
          style={
            converted
              ? { background: "#059669", color: "#fff", boxShadow: "0 6px 14px -8px rgba(5,150,105,.7)" }
              : { background: "var(--app-accent-light)", color: "var(--app-accent-text)", borderColor: "rgba(30,64,175,0.18)" }
          }
        >
          {converted ? "转换完成 ✓" : "转换为 Markdown"}
          {!converted && (
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m0 0l-6-6m6 6l-6 6" /></svg>
          )}
        </button>
      </div>

      <div className="shrink-0 px-3 pb-3 pt-2.5">
        <div
          className="rounded-[14px] border p-2.5"
          style={{
            borderColor: "var(--app-border)",
            background: "linear-gradient(180deg, #fbfdff 0%, #f3f7ff 100%)",
          }}
        >
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-0.5 rounded-[10px] border p-0.5" style={{ borderColor: "var(--app-border)", background: "var(--app-surface)" }}>
              {([
                { id: "text" as const, label: "文案", title: "AI 生成文章文案（文本模型）", icon: <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" /></svg> },
                { id: "image" as const, label: "配图", title: "AI 文生图（生图模型）", icon: <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 21h16.5A1.5 1.5 0 0021.75 19.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v13.5A1.5 1.5 0 003.75 21z" /></svg> },
              ]).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setAiMode(m.id)}
                  title={m.title}
                  className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium"
                  style={
                    aiMode === m.id
                      ? { background: "var(--app-accent)", color: "#fff", boxShadow: "var(--shadow-btn)" }
                      : { color: "var(--app-text-secondary)" }
                  }
                >
                  {m.icon}
                  {m.label}
                </button>
              ))}
            </div>
            <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "var(--app-text-tertiary)" }}>
              {aiMode === "image" && <span className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--app-accent-red)" }} />}
              {aiMode === "image" ? "文生图" : "AI 写作"}
            </span>
          </div>

          <div className="relative">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  if (generating) handleStop()
                  else if (aiMode === "image") handleGenerateImage()
                  else handleGenerate()
                }
              }}
              placeholder={aiMode === "image" ? "描述想要的配图，例如：扁平插画风格的公众号封面，浅蓝底色…" : "输入主题或提示词，让 AI 帮你生成文章文案…"}
              rows={2}
              className="w-full resize-none rounded-[12px] border bg-white px-3 py-2.5 pb-9 pr-10 text-[12px] leading-relaxed text-app-text outline-none placeholder:text-app-text-tertiary"
              style={{
                borderColor: generating ? "rgba(30,64,175,0.45)" : "var(--app-border)",
                boxShadow: generating ? "0 0 0 3px rgba(30,64,175,0.10)" : undefined,
              }}
            />
            {generating && (
              <div className="pointer-events-none absolute inset-0 rounded-[12px] ring-2 ring-app-accent/20" />
            )}
            {generating && (
              <div className="absolute bottom-1.5 left-3 flex items-center gap-1.5">
                <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: "var(--app-accent)" }}>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: "var(--app-accent)" }} />
                  {genProgress}{".".repeat(dotCount)}
                </span>
              </div>
            )}
            <button
              onClick={generating ? handleStop : aiMode === "image" ? handleGenerateImage : handleGenerate}
              disabled={!generating && !prompt.trim()}
              className="absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-[9px] text-white transition-transform active:scale-90 disabled:cursor-not-allowed disabled:opacity-30"
              style={{
                background: generating
                  ? "linear-gradient(180deg, #f92a4d, var(--app-accent-red))"
                  : "linear-gradient(180deg, #2449c4, var(--app-accent))",
                boxShadow: "var(--shadow-btn)",
              }}
              title={generating ? "停止" : "发送"}
            >
              {generating ? (
                <svg className="h-3 w-3 text-white" fill="currentColor" viewBox="0 0 16 16">
                  <rect x="3" y="3" width="4" height="10" rx="0.8" />
                  <rect x="9" y="3" width="4" height="10" rx="0.8" />
                </svg>
              ) : (
                <svg className="h-3.5 w-3.5 text-white" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m0 0l-6-6m6 6l-6 6" />
                </svg>
              )}
            </button>
          </div>

          {aiMode === "image" && (imgUrl || imgMsg) && (
            <div className="mt-2 rounded-[12px] border bg-white p-2" style={{ borderColor: "var(--app-border)" }}>
              {imgUrl && (
                <>
                  <div className="max-h-40 overflow-hidden rounded-lg bg-white">
                    <img src={imgUrl} alt="AI 生成配图" className="max-h-40 w-full object-contain" />
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      onClick={handleInsertImage}
                      disabled={imgInserted}
                      className="btn btn-primary flex-1"
                      style={imgInserted ? { background: "#059669" } : undefined}
                    >
                      {imgInserted ? "已插入文章末尾 ✓" : "插入文章末尾"}
                    </button>
                    <button
                      onClick={handleGenerateImage}
                      disabled={generating}
                      className="btn btn-secondary"
                    >
                      重新生成
                    </button>
                  </div>
                </>
              )}
              {imgMsg && (
                <p className="mt-1 text-[10px] leading-relaxed text-app-text-tertiary">{imgMsg}</p>
              )}
            </div>
          )}

          <p className="mt-2 px-0.5 text-[10px]" style={{ color: "var(--app-text-tertiary)" }}>
            <span className="kbd mr-1">Enter</span> 发送
            <span className="mx-1 opacity-40">·</span>
            <span className="kbd mr-1">Shift</span>+<span className="kbd mx-0.5">Enter</span> 换行
          </p>
        </div>
      </div>

      {showImgbbDialog && <ImgbbDialog />}
    </aside>
  )
}

/** ImgBB 图床配置弹窗 */
function ImgbbDialog() {
  const imgbbKey = useSettingsStore((s) => s.imgbbKey)
  const saveImgbbConfig = useSettingsStore((s) => s.saveImgbbConfig)
  const clearImgbbConfig = useSettingsStore((s) => s.clearImgbbConfig)
  const setShowImgbbDialog = useSettingsStore((s) => s.setShowImgbbDialog)
  const [key, setKey] = useState(imgbbKey)
  const [showKey, setShowKey] = useState(false)
  const [expirePreset, setExpirePreset] = useState("")
  const [customDays, setCustomDays] = useState("")

  const calcExpiration = (): number => {
    if (expirePreset === "custom" && customDays) return parseInt(customDays) * 86400
    if (expirePreset) return parseInt(expirePreset)
    return 0
  }
  const handleSave = () => {
    if (!key.trim()) { clearImgbbConfig() } else { saveImgbbConfig(key, calcExpiration()) }
    setShowImgbbDialog(false)
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/35 backdrop-blur-[3px]" onClick={() => setShowImgbbDialog(false)}>
      <div className="dialog-card w-[400px] p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-app-text">ImgBB 图床配置</span>
          <button onClick={() => setShowImgbbDialog(false)} className="icon-btn h-7 w-7">
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="mt-3 rounded-xl border p-3 text-[11.5px] leading-relaxed text-app-text-secondary" style={{ borderColor: "var(--app-border)", background: "var(--app-hover)" }}>
          <p>图片属于您的隐私文件，建议自行注册图床账号来管理图片。</p>
          <p className="mt-1.5">ImgBB 提供免费图片托管，注册后即可获取 API Key 使用。</p>
          <a href="https://imgbb.com/" target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 font-medium text-app-accent hover:underline">前往注册 →</a>
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-app-text-secondary">API Key</label>
            <div className="flex items-center gap-2">
              <input
                type={showKey ? "text" : "password"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="输入 ImgBB API Key"
                className="input-base flex-1"
              />
              <button onClick={() => setShowKey(!showKey)} className="btn btn-secondary">
                {showKey ? "隐藏" : "显示"}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-app-text-secondary">过期时长（默认无限时长）</label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "6 小时", value: "21600" },
                { label: "1 天", value: "86400" },
                { label: "3 天", value: "259200" },
              ].map((p) => (
                <button
                  key={p.value}
                  onClick={() => { setExpirePreset(expirePreset === p.value ? "" : p.value); setCustomDays("") }}
                  className="h-7 rounded-lg border px-2.5 text-[11px] font-medium"
                  style={expirePreset === p.value ? { borderColor: "var(--app-accent)", background: "var(--app-accent-light)", color: "var(--app-accent-text)" } : { borderColor: "var(--app-border)", color: "var(--app-text-secondary)" }}
                >
                  {p.label}
                </button>
              ))}
              <button
                onClick={() => { setExpirePreset(expirePreset === "custom" ? "" : "custom"); if (expirePreset !== "custom") setCustomDays("") }}
                className="h-7 rounded-lg border px-2.5 text-[11px] font-medium"
                style={expirePreset === "custom" ? { borderColor: "var(--app-accent)", background: "var(--app-accent-light)", color: "var(--app-accent-text)" } : { borderColor: "var(--app-border)", color: "var(--app-text-secondary)" }}
              >
                自定义
              </button>
              {expirePreset === "custom" && (
                <div className="flex items-center gap-1">
                  <input
                    value={customDays}
                    onChange={(e) => setCustomDays(e.target.value.replace(/\D/g, ""))}
                    placeholder="天数"
                    className="h-7 w-16 rounded-lg border px-2 text-[11px] text-app-text outline-none"
                    style={{ borderColor: "var(--app-border)" }}
                  />
                  <span className="text-[11px] text-app-text-tertiary">天</span>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button onClick={() => setShowImgbbDialog(false)} className="btn btn-secondary">取消</button>
          <button onClick={handleSave} className="btn btn-primary">保存</button>
        </div>
      </div>
    </div>
  )
}
