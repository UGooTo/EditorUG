import { useCallback, useEffect, useState } from "react"
import { useThemeStore } from "./store/useThemeStore"
import { useSettingsStore } from "./store/useSettingsStore"
import { useEditorStore } from "./store/useEditorStore"
import { TopBar } from "./components/layout/TopBar"
import { LeftPanel } from "./components/layout/LeftPanel"
import { MiddlePanel } from "./components/layout/MiddlePanel"
import { RightPanel } from "./components/layout/RightPanel"
import { ApiKeyDialog } from "./components/topbar/ApiKeyDialog"
import { CustomThemeDialog } from "./components/topbar/CustomThemeDialog"
import { BalanceAlert } from "./components/topbar/BalanceAlert"
import { FeishuDialog } from "./components/topbar/FeishuDialog"

const LS_LEFT = "gzh_layout_left_width"
const LS_RIGHT = "gzh_layout_right_width"
const DEFAULT_LEFT = 336
const DEFAULT_RIGHT = 420
const MIN_LEFT = 270
const MAX_LEFT = 500
const MIN_RIGHT = 340
const MAX_RIGHT = 640
/** 中间 Markdown 编辑器保留的最小宽度 */
const MIN_MIDDLE = 420

function readWidth(key: string, fallback: number): number {
  try {
    const n = Number(localStorage.getItem(key))
    return Number.isFinite(n) && n > 0 ? n : fallback
  } catch {
    return fallback
  }
}

/** 三栏之间的拖拽分隔条 */
function ResizeHandle({
  onPointerDown,
  onDoubleClick,
  active,
}: {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void
  onDoubleClick: () => void
  active: boolean
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="拖动调整宽度，双击恢复默认"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className="group relative flex w-3 shrink-0 cursor-col-resize touch-none select-none items-stretch justify-center"
    >
      <div
        className="my-2 w-[3px] rounded-full transition-colors duration-150"
        style={{ background: active ? "rgba(30,64,175,0.65)" : "transparent" }}
      />
      <div
        className={`pointer-events-none absolute top-1/2 flex h-9 w-[12px] -translate-y-1/2 items-center justify-center rounded-full border shadow-sm transition group-hover:opacity-100 ${
          active ? "opacity-100" : "opacity-0"
        }`}
        style={{ borderColor: "var(--app-border)", background: "#fff" }}
      >
        <svg width="6" height="14" viewBox="0 0 6 14" fill="none">
          <circle cx="3" cy="4" r="1" fill="#64748b" />
          <circle cx="3" cy="10" r="1" fill="#64748b" />
        </svg>
      </div>
    </div>
  )
}

function ClearConfirmDialog() {
  const clearConfirmOpen = useEditorStore((s) => s.clearConfirmOpen)
  const setClearConfirmOpen = useEditorStore((s) => s.setClearConfirmOpen)
  const clearAll = useEditorStore((s) => s.clearAll)

  if (!clearConfirmOpen) return null

  return (
    <div className="overlay" onClick={() => setClearConfirmOpen(false)}>
      <div className="dialog-card w-[400px] p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-500">
            <svg style={{ width: 18, height: 18 }} fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-app-text">清空全部内容</p>
            <p className="mt-1 text-xs leading-relaxed text-app-text-secondary">
              清空后，文案内容、Markdown 和预览三个区域的内容都会被清除，此操作不可恢复。
            </p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setClearConfirmOpen(false)} className="btn btn-secondary">取消</button>
          <button
            onClick={clearAll}
            className="btn text-white"
            style={{ background: "linear-gradient(180deg, #f92a4d, var(--app-accent-red))" }}
          >
            确认清空
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const leftPanelOpen = useEditorStore((s) => s.leftPanelOpen)
  const websiteThemeId = useThemeStore((s) => s.websiteThemeId)
  const loadCustomThemes = useThemeStore((s) => s.loadCustomThemes)
  const loadSettings = useSettingsStore((s) => s.loadSettings)
  const loadImgbbConfig = useSettingsStore((s) => s.loadImgbbConfig)

  const [leftWidth, setLeftWidth] = useState(() => readWidth(LS_LEFT, DEFAULT_LEFT))
  const [rightWidth, setRightWidth] = useState(() => readWidth(LS_RIGHT, DEFAULT_RIGHT))
  const [dragging, setDragging] = useState<null | "left" | "right">(null)

  useEffect(() => {
    loadCustomThemes()
    loadSettings()
    loadImgbbConfig()
  }, [loadCustomThemes, loadSettings, loadImgbbConfig])

  useEffect(() => {
    document.documentElement.setAttribute("data-website-theme", websiteThemeId)
  }, [websiteThemeId])

  useEffect(() => {
    try { localStorage.setItem(LS_LEFT, String(Math.round(leftWidth))) } catch { /* ignore */ }
  }, [leftWidth])
  useEffect(() => {
    try { localStorage.setItem(LS_RIGHT, String(Math.round(rightWidth))) } catch { /* ignore */ }
  }, [rightWidth])

  // 窗口变窄时自动收缩两侧，保证中间编辑器可用
  useEffect(() => {
    const onResize = () => {
      const total = window.innerWidth
      const left = useEditorStore.getState().leftPanelOpen
      setRightWidth((rw) => Math.max(MIN_RIGHT, Math.min(rw, total - (left ? 290 : 60) - 380)))
      setLeftWidth((lw) => Math.max(MIN_LEFT, Math.min(lw, total - MIN_RIGHT - 380)))
    }
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const beginDrag = useCallback(
    (side: "left" | "right", e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      const startX = e.clientX
      const startLeft = leftWidth
      const startRight = rightWidth
      const total = window.innerWidth
      setDragging(side)
      document.body.style.cursor = "col-resize"
      document.body.style.userSelect = "none"

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        if (side === "left") {
          const maxAllowed = Math.min(MAX_LEFT, total - startRight - MIN_MIDDLE)
          setLeftWidth(Math.max(MIN_LEFT, Math.min(maxAllowed, startLeft + dx)))
        } else {
          const maxAllowed = Math.min(MAX_RIGHT, total - (leftPanelOpen ? startLeft : 44) - MIN_MIDDLE)
          setRightWidth(Math.max(MIN_RIGHT, Math.min(maxAllowed, startRight - dx)))
        }
      }
      const onUp = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onUp)
        document.body.style.cursor = ""
        document.body.style.userSelect = ""
        setDragging(null)
      }
      window.addEventListener("pointermove", onMove)
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onUp)
    },
    [leftWidth, rightWidth, leftPanelOpen],
  )

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden px-3 py-3">
      <TopBar />
      <div className="mt-2.5 flex min-h-0 flex-1 overflow-hidden">
        {leftPanelOpen ? (
          <>
            <LeftPanel style={{ width: leftWidth }} />
            <ResizeHandle
              onPointerDown={(e) => beginDrag("left", e)}
              onDoubleClick={() => setLeftWidth(DEFAULT_LEFT)}
              active={dragging === "left"}
            />
          </>
        ) : (
          <>
            <button
              onClick={() => useEditorStore.getState().setLeftPanelOpen(true)}
              className="group flex w-9 shrink-0 flex-col items-center justify-center gap-2 rounded-[14px] border text-app-text-tertiary transition hover:text-app-text"
              style={{ borderColor: "var(--app-border)", background: "var(--app-surface)", boxShadow: "var(--shadow-panel)" }}
              title="展开左侧面板"
            >
              <svg className="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
              <span className="text-[10px] font-medium tracking-[0.2em] [writing-mode:vertical-rl]">展开文案区</span>
            </button>
            <div className="w-3 shrink-0" />
          </>
        )}
        <MiddlePanel />
        <ResizeHandle
          onPointerDown={(e) => beginDrag("right", e)}
          onDoubleClick={() => setRightWidth(DEFAULT_RIGHT)}
          active={dragging === "right"}
        />
        <RightPanel style={{ width: rightWidth }} />
      </div>
      <ApiKeyDialog />
      <CustomThemeDialog />
      <BalanceAlert />
      <FeishuDialog />
      <ClearConfirmDialog />
    </div>
  )
}
