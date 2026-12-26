import { useRef, useEffect, useState, type CSSProperties } from "react"
import { useEditorStore } from "../../store/useEditorStore"
import { useSettingsStore } from "../../store/useSettingsStore"
import { useThemeStore } from "../../store/useThemeStore"
import { copyHtmlToClipboard, downloadHtml } from "../../lib/clipboard/copyHtml"
import type { ValidationResult, StreamStatus } from "../../types"
import { domToPng, domToCanvas } from "modern-screenshot"

export function RightPanel({ style }: { style?: CSSProperties }) {
  const setShowFeishuDialog = useSettingsStore((s) => s.setShowFeishuDialog)
  const generatedHtml = useEditorStore((s) => s.generatedHtml)
  const streamStatus = useEditorStore((s) => s.streamStatus)
  const streamProgress = useEditorStore((s) => s.streamProgress)
  const validationResult = useEditorStore((s) => s.validationResult)
  const selectedThemeId = useThemeStore((s) => s.selectedThemeId)
  const getAllThemes = useThemeStore((s) => s.getAllThemes)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [capturing, setCapturing] = useState(false)
  const [showScreenshotDialog, setShowScreenshotDialog] = useState(false)

  const allThemes = getAllThemes()
  const theme = Array.isArray(allThemes) ? allThemes.find((t) => t && t.id === selectedThemeId) : undefined
  const isLoading = streamStatus === "streaming" && !generatedHtml

  // 写入 iframe 内容，仅当 generatedHtml 变化时触发；重写前保存滚动位置，重写后恢复
  useEffect(() => {
    if (iframeRef.current && generatedHtml) {
      const doc = iframeRef.current.contentDocument
      if (doc) {
        const win = iframeRef.current.contentWindow
        const savedScrollY = win?.scrollY || 0
        doc.open()
        doc.write("<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><style>body{margin:0;padding:10px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;}.gzh-wrapper{max-width:677px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);}</style></head><body><div class=\"gzh-wrapper\">" + generatedHtml + "</div></body></html>")
        doc.close()
        requestAnimationFrame(() => {
          try {
            const win = iframeRef.current?.contentWindow
            if (win) {
              win.scrollTo(0, savedScrollY)
            }
          } catch {
            // 跨域安全限制时忽略
          }
        })
      }
    }
  }, [generatedHtml])

  // 实时渲染中自动跟随最新内容滚动到底部
  useEffect(() => {
    if (streamStatus === "streaming" && generatedHtml) {
      requestAnimationFrame(() => {
        try {
          const win = iframeRef.current?.contentWindow
          if (win) {
            win.scrollTo(0, win.document.body.scrollHeight)
          }
        } catch {
          // 跨域安全限制时忽略
        }
      })
    }
  }, [streamStatus, generatedHtml])

  const handleCopy = async () => {
    const ok = await copyHtmlToClipboard(generatedHtml)
    setCopied(ok)
    if (copyTimer.current) clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopied(false), 2000)
  }

  // 创建宽度为渲染HTML原始宽度的容器并等待资源加载
  const createContainer = async (width: number) => {
    const container = document.createElement("div")
    container.style.cssText =
      `position:fixed;left:-99999px;top:0;width:${width}px;background:#fff;z-index:-1;`
    container.innerHTML = generatedHtml
    document.body.appendChild(container)
    const imgs = Array.from(container.querySelectorAll("img")) as HTMLImageElement[]
    await Promise.all(
      imgs.map((img) =>
        img.complete && img.naturalHeight !== 0
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve(); img.onerror = () => resolve()
            })
      )
    )
    if (document.fonts?.ready) await document.fonts.ready
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    return container
  }

  const handleScreenshot = async () => {
    setShowScreenshotDialog(false)
    if (!generatedHtml) return
    setCapturing(true)
    const container = await createContainer(677)
    try {
      const dataUrl = await domToPng(container, {
        scale: 2, backgroundColor: "#ffffff",
        width: 677, height: container.scrollHeight,
        style: { margin: "0", padding: "0" },
      })
      const link = document.createElement("a")
      link.download = `排版截图_${theme?.name || "article"}.png`
      link.href = dataUrl
      link.click()
    } catch (err) { console.error("截图失败:", err) }
    finally { document.body.removeChild(container); setCapturing(false) }
  }

  const handleSliceScreenshot = async () => {
    setShowScreenshotDialog(false)
    if (!generatedHtml) return
    setCapturing(true)
    const W = 677
    const H = Math.round(677 * 1.33) // ≈ 900
    const container = await createContainer(W)
    try {
      const canvas = await domToCanvas(container, {
        scale: 2, backgroundColor: "#ffffff",
        width: W, height: container.scrollHeight,
        style: { margin: "0", padding: "0" },
      })
      const W_RAW = W * 2
      const H_RAW = H * 2
      const totalH = canvas.height
      const baseName = `截图_${theme?.name || "article"}`
      let part = 1
      for (let top = 0; top < totalH; top += H_RAW, part++) {
        const c = document.createElement("canvas")
        c.width = W
        c.height = H
        const ctx = c.getContext("2d")!
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, W, H)
        // 从 2x 源采样缩放到逻辑尺寸，保持清晰度
        ctx.drawImage(canvas, 0, top, W_RAW, H_RAW, 0, 0, W, H)
        const link = document.createElement("a")
        link.download = `${baseName}_${part}.png`
        link.href = c.toDataURL("image/png")
        link.click()
      }
    } catch (err) { console.error("截贴图失败:", err) }
    finally { document.body.removeChild(container); setCapturing(false) }
  }

  return (
    <section className="panel relative min-w-0 shrink-0" style={style}>
      <div className="panel-header">
        <div className="flex min-w-0 items-center gap-2">
          <span className="panel-title">
            <span className="panel-title-mark" />
            排版预览
          </span>
          {theme && (
            <span
              className="flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-[3px] text-[10.5px] font-semibold"
              style={{ borderColor: "rgba(30,64,175,0.18)", background: "var(--app-accent-light)", color: "var(--app-accent-text)" }}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: theme.color }} />
              <span className="max-w-[96px] truncate">{theme.name}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => downloadHtml(generatedHtml, "article.html")}
            disabled={!generatedHtml}
            className="icon-btn"
            title="导出 HTML"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
          </button>
          <button
            onClick={() => setShowScreenshotDialog(true)}
            disabled={!generatedHtml || capturing}
            className="icon-btn"
            title="导出截图"
          >
            {capturing ? (
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" /><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
            ) : (
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" /><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" /></svg>
            )}
          </button>
        </div>
      </div>

      {/* 操作栏：复制到公众号 / 发送到飞书文档 */}
      <div className="flex shrink-0 items-center gap-2 px-3.5 pb-3 pt-3" style={{ background: "#fff" }}>
        <button
          onClick={handleCopy}
          disabled={!generatedHtml || !validationResult?.passed}
          className="btn btn-primary min-w-0 flex-1"
          title={!validationResult?.passed ? "校验通过后才可复制" : "复制排版结果，到公众号编辑器粘贴"}
        >
          {copied ? (
            <>
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
              <span className="truncate">已复制</span>
            </>
          ) : (
            <>
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 01-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 011.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 00-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 01-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5a3.375 3.375 0 00-3.375-3.375H9.75" /></svg>
              <span className="truncate">复制到公众号</span>
            </>
          )}
        </button>
        <button
          onClick={() => setShowFeishuDialog(true, true)}
          disabled={!generatedHtml}
          className="btn min-w-0 flex-1"
          style={{
            background: "linear-gradient(180deg, #f8fbff, #eef4ff)",
            borderColor: "rgba(51,112,255,.28)",
            color: "#1e40af",
            boxShadow: "0 6px 14px -10px rgba(51,112,255,.55)",
          }}
          title={!generatedHtml ? "先生成排版内容" : "把当前排版内容发送到飞书文档"}
        >
          <svg className="h-3.5 w-3.5 shrink-0" style={{ color: "#3370ff" }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" />
          </svg>
          <span className="truncate">发送到飞书文档</span>
        </button>
      </div>

      <div
        className="flex-1 overflow-y-auto p-3.5"
        style={{
          background:
            "radial-gradient(560px 220px at 80% -8%, rgba(37,99,235,0.08), transparent 70%), linear-gradient(180deg, #f7f9fd 0%, #eef3fb 100%)",
        }}
      >
        {isLoading ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-app-text-tertiary">
            <div className="relative flex h-14 w-14 items-center justify-center">
              <span className="absolute inset-0 rounded-2xl bg-app-accent-light" />
              <svg className="relative h-7 w-7 animate-spin text-app-accent" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.6" className="opacity-20" />
                <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </div>
            <div className="flex flex-col items-center gap-1">
              <p className="text-[13px] font-semibold text-app-text">AI 正在排版</p>
              <p className="text-[11px]">{streamProgress || "加载主题组件库..."}</p>
            </div>
            <div className="h-1 w-40 overflow-hidden rounded-full bg-app-border">
              <div className="animate-shimmer h-full w-full" />
            </div>
          </div>
        ) : generatedHtml ? (
          <iframe
            ref={iframeRef}
            className="h-full min-h-[500px] w-full rounded-xl bg-white"
            style={{ border: "1px solid var(--app-border)", boxShadow: "0 12px 28px -20px rgba(15,23,42,0.35)" }}
            title="排版预览"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-app-text-tertiary">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border" style={{ borderColor: "var(--app-border)", background: "rgba(255,255,255,0.8)", boxShadow: "0 10px 24px -18px rgba(15,23,42,0.35)" }}>
              <svg className="h-7 w-7" style={{ color: "var(--app-accent)" }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0V12a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 12V5.25" />
              </svg>
            </div>
            <div className="text-center">
              <p className="text-[13px] font-semibold" style={{ color: "var(--app-text-secondary)" }}>等待排版</p>
              <p className="mt-1 text-[11px]">在中间面板写好 Markdown，点击「排版渲染」即可预览成品</p>
            </div>
          </div>
        )}
      </div>

      <ValidationFooter
        result={validationResult || { passed: false, errors: [], warnings: [], spanLeafCount: 0 }}
        status={streamStatus}
        progress={streamProgress}
      />

      {showScreenshotDialog && (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setShowScreenshotDialog(false)}
        >
          <div
            className="w-72 overflow-hidden rounded-2xl bg-app-surface shadow-2xl ring-1 ring-app-border"
            onClick={(e) => e.stopPropagation()}
            style={{ animation: "dialogIn 0.18s ease-out" }}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-app-border px-5 py-3.5">
              <div className="flex items-center gap-2">
                <svg className="h-4 w-4 text-app-accent" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                </svg>
                <span className="text-sm font-semibold text-app-text">选择截图方式</span>
              </div>
              <button
                onClick={() => setShowScreenshotDialog(false)}
                className="flex h-6 w-6 items-center justify-center rounded-md text-app-text-tertiary transition hover:bg-app-hover hover:text-app-text"
              >
                <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Options */}
            <div className="p-2.5">
              {/* 截长图 */}
              <button
                onClick={handleScreenshot}
                className="group flex w-full items-start gap-3 rounded-xl p-3 text-left transition hover:bg-app-hover"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-app-accent-light text-app-accent transition group-hover:scale-105">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
                  </svg>
                </span>
                <div className="flex-1 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-app-text">截长图</span>
                    <span className="rounded bg-app-accent/10 px-1.5 py-0.5 text-[9px] font-medium text-app-accent">完整</span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-app-text-tertiary">截取整篇文章为 1 张完整长图</p>
                </div>
                <svg className="h-4 w-4 shrink-0 text-app-text-tertiary opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
              </button>

              <div className="my-1 h-px bg-app-border/60" />

              {/* 截贴图 */}
              <button
                onClick={handleSliceScreenshot}
                className="group flex w-full items-start gap-3 rounded-xl p-3 text-left transition hover:bg-app-hover"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600 transition group-hover:scale-105 dark:bg-amber-900/30 dark:text-amber-400">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z" />
                  </svg>
                </span>
                <div className="flex-1 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-app-text">截贴图</span>
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">分段</span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-app-text-tertiary">每张尺寸比例 1:1.33，适用于公众号、小红书、抖音等平台的图文</p>
                </div>
                <svg className="h-4 w-4 shrink-0 text-app-text-tertiary opacity-0 transition group-hover:opacity-100" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function ValidationFooter({
  result,
  status,
  progress,
}: {
  result: ValidationResult
  status: StreamStatus
  progress: string
}) {
  const [showWarnings, setShowWarnings] = useState(false)

  return (
    <div className="shrink-0 px-4 py-2.5" style={{ borderTop: "1px solid var(--app-border)", background: "linear-gradient(180deg, #ffffff, #f9fbff)" }}>
      <div className="flex items-center gap-2.5 text-[11px]">
        {result.passed ? (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-semibold" style={{ background: "#e8f7ef", color: "#047857" }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#10b981" }} />
            校验通过
          </span>
        ) : result.errors.length > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2 py-[3px] text-[10.5px] font-semibold text-rose-600">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            {result.errors.length} 个错误
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-medium" style={{ background: "var(--app-hover)", color: "var(--app-text-tertiary)" }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--app-text-tertiary)" }} />
            待检验
          </span>
        )}
        <span className="text-[10.5px]" style={{ color: "var(--app-text-tertiary)" }}>span leaf · {result.spanLeafCount}</span>
        {result.warnings.length > 0 && (
          <button
            onClick={() => setShowWarnings((v) => !v)}
            className="cursor-pointer rounded-full bg-amber-50 px-2 py-[3px] text-[10.5px] font-medium text-amber-600 transition hover:bg-amber-100"
          >
            {result.warnings.length} 个警告 {showWarnings ? "▲" : "▼"}
          </button>
        )}
        {status === "error" && (
          <span className="ml-auto max-w-[46%] truncate text-rose-500" title={progress}>{progress}</span>
        )}
      </div>
      {result.errors.length > 0 && (
        <div className="mt-1.5 space-y-0.5">
          {result.errors.slice(0, 10).map((e, i) => (
            <p key={i} className="text-[10.5px] text-rose-500">• {e.message}</p>
          ))}
          {result.errors.length > 10 && (
            <p className="mt-1 text-[10.5px] text-rose-400">…还有 {result.errors.length - 10} 个错误未显示</p>
          )}
        </div>
      )}
      {showWarnings && result.warnings.length > 0 && (
        <div className="mt-1.5 space-y-0.5 border-t pt-1.5" style={{ borderColor: "var(--app-border)" }}>
          {result.warnings.slice(0, 5).map((w, i) => (
            <p key={i} className="text-[10.5px] text-amber-600">• {w.message}</p>
          ))}
        </div>
      )}
    </div>
  )
}
