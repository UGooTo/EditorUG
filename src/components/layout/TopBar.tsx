import { useState, useEffect, useMemo, useRef } from 'react'
import { useThemeStore } from '../../store/useThemeStore'
import { useSettingsStore } from '../../store/useSettingsStore'
import type { ThemeMeta } from '../../types'
import { getApiKey } from '../../lib/storage/crypto'
import { HistoryDialog } from '../topbar/HistoryDialog'
import { useHistoryStore } from '../../store/useHistoryStore'
import logoUrl from '../../assets/logo.png'

export function TopBar() {
  const builtinThemes = useThemeStore((s) => s.builtinThemes)
  const customThemes = useThemeStore((s) => s.customThemes)
  const selectedThemeId = useThemeStore((s) => s.selectedThemeId)
  const selectTheme = useThemeStore((s) => s.selectTheme)
  const websiteThemeId = useThemeStore((s) => s.websiteThemeId)
  const setWebsiteTheme = useThemeStore((s) => s.setWebsiteTheme)
  const loadHistory = useHistoryStore((s) => s.loadRecords)

  const setShowApiKeyDialog = useSettingsStore((s) => s.setShowApiKeyDialog)
  const setShowCustomThemeDialog = useSettingsStore((s) => s.setShowCustomThemeDialog)
  const keyVersion = useSettingsStore((s) => s.keyVersion)
  const providerId = useSettingsStore((s) => s.providerId)

  const yuguKey = useMemo(() => getApiKey(providerId || 'yugu'), [keyVersion, providerId])
  const anyKeyValid = !!yuguKey?.apiKey

  const [deleteTarget, setDeleteTarget] = useState<ThemeMeta | null>(null)
  const [showHistory, setShowHistory] = useState(false)
  const uiThemeColors = [{ id: 'editorug', name: 'EditorUG 默认', color: '#1e40af', scene: '', underlineCss: '', componentFile: '', isBuiltin: true } as ThemeMeta, ...builtinThemes.slice(0, 3)]
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => { loadHistory() }, [loadHistory])

  // 选中主题后自动滚动到可见区域
  useEffect(() => {
    if (!scrollRef.current || !selectedThemeId) return
    const el = scrollRef.current.querySelector(`[data-theme-id="${selectedThemeId}"]`) as HTMLElement | null
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'smooth' })
  }, [selectedThemeId])

  return (
    <header className="flex shrink-0 flex-col gap-2">
      {/* 品牌栏 */}
      <div
        className="flex items-center gap-3 rounded-[16px] border px-3.5 py-2.5"
        style={{
          borderColor: 'var(--app-border)',
          background: '#ffffff',
          boxShadow: 'var(--shadow-panel)',
        }}
      >
        <div className="flex shrink-0 items-center gap-2.5">
          <span
            className="inline-flex h-9 w-9 items-center justify-center rounded-full"
            style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.06), 0 6px 14px -8px rgba(30,64,175,0.5)' }}
          >
            <img src={logoUrl} alt="EditorUG" className="h-9 w-9 rounded-full object-contain" />
          </span>
          <div className="flex flex-col leading-none">
            <span className="flex items-center gap-1.5 text-[15px] font-bold tracking-tight text-app-text">
              EditorUG
              <span className="h-1.5 w-1.5 rounded-full bg-app-accent-red" aria-hidden="true" />
            </span>
            <span className="mt-[5px] text-[10.5px] font-medium tracking-wide text-app-text-tertiary">公众号 AI 排版工作台</span>
          </div>
          <span className="chip ml-1 hidden lg:inline-flex">v0.1</span>
        </div>

        <div className="flex-1" />

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowCustomThemeDialog(true)}
            className="btn btn-secondary"
            title="用文字描述或参考图生成专属排版主题"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14m-7-7h14" /></svg>
            自定义主题
          </button>
          <button onClick={() => setShowHistory(true)} className="btn btn-secondary" title="排版历史">
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            历史
          </button>

          <span className="divider-v mx-1" />

          <WebsiteThemeSwitcher
            websiteThemeId={websiteThemeId}
            themes={uiThemeColors}
            onSwitch={setWebsiteTheme}
          />

          <span className="divider-v mx-1" />

          <button
            onClick={() => setShowApiKeyDialog(true)}
            className="flex h-8 items-center gap-2 rounded-[10px] border px-2.5 text-[11.5px] font-medium"
            style={
              anyKeyValid
                ? { borderColor: 'rgba(30,64,175,0.22)', background: 'var(--app-accent-light)', color: 'var(--app-accent-text)' }
                : { borderColor: 'var(--app-border)', background: 'var(--app-surface)', color: 'var(--app-text-secondary)' }
            }
            title="配置鱼骨API Key、文本模型与生图模型"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: anyKeyValid ? '#10b981' : 'var(--app-accent-red)',
                boxShadow: anyKeyValid ? '0 0 0 3px rgba(16,185,129,0.15)' : '0 0 0 3px rgba(231,20,56,0.14)',
              }}
            />
            <span className="max-w-[150px] truncate">{anyKeyValid ? yuguKey?.modelId : '配置 API'}</span>
            <svg className="h-3 w-3 opacity-50" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" /></svg>
          </button>
        </div>
      </div>

      {/* 排版主题栏 */}
      <div
        className="flex items-center gap-2.5 rounded-[16px] border px-3.5 py-2"
        style={{
          borderColor: 'var(--app-border)',
          background: '#ffffff',
          boxShadow: 'var(--shadow-panel)',
        }}
      >
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-wide text-app-text-tertiary">
          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.098 19.902a3.75 3.75 0 005.304 0l6.401-6.402M6.75 21A3.75 3.75 0 013 17.25V4.125C3 3.504 3.504 3 4.125 3h5.25c.621 0 1.125.504 1.125 1.125v4.072M6.75 21a3.75 3.75 0 003.75-3.75V8.197M6.75 21h13.125c.621 0 1.125-.504 1.125-1.125v-5.25c0-.621-.504-1.125-1.125-1.125h-4.072M10.5 8.197l2.88-2.88c.438-.439 1.15-.439 1.59 0l3.712 3.713c.44.44.44 1.152 0 1.59l-2.879 2.88M6.75 17.25h.008v.008H6.75v-.008z" /></svg>
          排版主题
        </span>
        <span className="text-[11px] text-app-text-tertiary/60">·</span>
        <div ref={scrollRef} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
          {builtinThemes.map((theme) => (
            <ThemeChip
              key={theme.id}
              theme={theme}
              selected={selectedThemeId === theme.id}
              onClick={() => selectTheme(theme.id)}
            />
          ))}
          {customThemes.length > 0 && <span className="divider-v mx-0.5" />}
          {customThemes.map((theme) => (
            <ThemeChip
              key={theme.id}
              theme={theme}
              selected={selectedThemeId === theme.id}
              onClick={() => selectTheme(theme.id)}
              onDelete={() => setDeleteTarget(theme)}
            />
          ))}
        </div>
      </div>

      {/* 删除确认弹窗 */}
      {deleteTarget && (
        <div className="overlay" onClick={() => setDeleteTarget(null)}>
          <div className="dialog-card w-[380px] p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-500">
                <svg style={{ width: 18, height: 18 }} fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-app-text">删除自定义主题</p>
                <p className="mt-1 text-xs leading-relaxed text-app-text-secondary">
                  确定删除「{deleteTarget.name}」吗？删除后无法恢复。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setDeleteTarget(null)} className="btn btn-secondary">取消</button>
              <button
                onClick={() => {
                  useThemeStore.getState().deleteCustomTheme(deleteTarget.id)
                  setDeleteTarget(null)
                }}
                className="btn text-white"
                style={{ background: 'linear-gradient(180deg, #f92a4d, var(--app-accent-red))' }}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {showHistory && <HistoryDialog onClose={() => setShowHistory(false)} />}
    </header>
  )
}

function ThemeChip({
  theme,
  selected,
  onClick,
  onDelete,
}: {
  theme: ThemeMeta
  selected: boolean
  onClick: () => void
  onDelete?: () => void
}) {
  return (
    <button
      onClick={onClick}
      data-theme-id={theme.id}
      title={`${theme.name} · ${theme.scene}`}
      className="group relative flex h-8 shrink-0 items-center gap-1.5 rounded-full border pl-2 pr-3 text-[12px] font-medium"
      style={
        selected
          ? {
              borderColor: 'var(--app-accent)',
              background: '#ffffff',
              color: 'var(--app-accent-text)',
              boxShadow: '0 0 0 3px rgba(30,64,175,0.10), 0 6px 14px -10px rgba(30,64,175,0.65)',
            }
          : {
              borderColor: 'var(--app-border)',
              background: 'rgba(255,255,255,0.6)',
              color: 'var(--app-text-secondary)',
            }
      }
    >
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ background: theme.color, boxShadow: `0 0 0 2px ${theme.color}22` }}
      />
      <span className="whitespace-nowrap">{theme.name}</span>
      {!theme.isBuiltin && (
        <span
          className="ml-0.5 rounded-full px-1.5 py-[1px] text-[9px] font-semibold leading-none text-white"
          style={{ background: 'var(--app-accent-red)' }}
        >
          自定义
        </span>
      )}
      {onDelete && (
        <span
          role="button"
          tabIndex={0}
          title="删除主题"
          onClick={(e) => { e.stopPropagation(); onDelete() }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onDelete() } }}
          className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full text-app-text-tertiary opacity-0 transition hover:bg-rose-50 hover:text-rose-500 group-hover:opacity-100"
        >
          <svg className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </span>
      )}
    </button>
  )
}

function WebsiteThemeSwitcher({
  websiteThemeId,
  themes,
  onSwitch,
}: {
  websiteThemeId: string
  themes: ThemeMeta[]
  onSwitch: (id: string) => void
}) {
  return (
    <div className="flex items-center gap-1.5" title="界面换肤">
      <span className="hidden text-[11px] font-medium text-app-text-tertiary xl:inline">换肤</span>
      <div className="flex items-center gap-1 rounded-full border p-1" style={{ borderColor: 'var(--app-border)', background: 'var(--app-surface)' }}>
        {themes.map((t) => (
          <button
            key={t.id}
            onClick={() => onSwitch(t.id)}
            className="relative h-[18px] w-[18px] rounded-full transition-transform hover:scale-110"
            style={{
              background: t.color,
              boxShadow: websiteThemeId === t.id ? `0 0 0 2px #fff, 0 0 0 3.5px ${t.color}` : 'inset 0 0 0 1px rgba(15,23,42,0.08)',
            }}
            title={`界面主题：${t.name}`}
          />
        ))}
      </div>
    </div>
  )
}
