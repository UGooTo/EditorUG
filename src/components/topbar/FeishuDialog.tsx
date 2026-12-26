import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../../store/useEditorStore'
import { useSettingsStore } from '../../store/useSettingsStore'
import { openExternal } from '../../lib/platform'
import {
  FEISHU_REDIRECT_URI,
  clearFeishuAuth,
  getFeishuAuthInfo,
  getFeishuConfig,
  isFeishuConfigured,
  saveFeishuConfig,
  sendHtmlToFeishu,
  startFeishuLogin,
  submitManualFeishuCallback,
  type FeishuSendProgress,
  type FeishuSendResult,
} from '../../lib/feishu/feishu'

interface ManualState {
  url: string
  state: string
  verifier: string
}

const FEISHU_BLUE = '#3370ff'

export function FeishuDialog() {
  const show = useSettingsStore((s) => s.showFeishuDialog)
  const autoSend = useSettingsStore((s) => s.feishuAutoSend)
  const setShow = useSettingsStore((s) => s.setShowFeishuDialog)
  const generatedHtml = useEditorStore((s) => s.generatedHtml)

  const [appId, setAppId] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [editingConfig, setEditingConfig] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [userName, setUserName] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [manual, setManual] = useState<ManualState | null>(null)
  const [manualInput, setManualInput] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [progress, setProgress] = useState<FeishuSendProgress | null>(null)
  const [result, setResult] = useState<FeishuSendResult | null>(null)
  const [copied, setCopied] = useState(false)
  const [configCopied, setConfigCopied] = useState(false)
  const autoStartedRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const refreshAuth = () => {
    const info = getFeishuAuthInfo()
    setLoggedIn(info.loggedIn && isFeishuConfigured())
    setUserName(info.userName)
  }

  // 每次打开时重置状态
  useEffect(() => {
    if (!show) { autoStartedRef.current = false; return }
    const cfg = getFeishuConfig()
    setAppId(cfg.appId)
    setAppSecret(cfg.appSecret)
    setConfigured(!!(cfg.appId && cfg.appSecret))
    setEditingConfig(false)
    setError('')
    setStatusText('')
    setManual(null)
    setManualInput('')
    setResult(null)
    setProgress(null)
    setCopied(false)
    setConfigCopied(false)
    setSending(false)
    refreshAuth()
    autoStartedRef.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  const runSend = async () => {
    if (!generatedHtml.trim()) {
      setError('当前没有排版预览内容，请先在中间面板完成排版渲染')
      return
    }
    setError('')
    setResult(null)
    setCopied(false)
    setSending(true)
    setProgress({ stage: 'create', message: '准备发送…' })
    try {
      const res = await sendHtmlToFeishu(generatedHtml, {
        onProgress: (p) => { if (mountedRef.current) setProgress(p) },
      })
      if (!mountedRef.current) return
      setResult(res)
    } catch (e) {
      if (!mountedRef.current) return
      const msg = e instanceof Error ? e.message : String(e)
      if (msg === 'FEISHU_NEED_LOGIN') {
        setLoggedIn(false)
        setError('飞书登录已过期，请重新登录后再发送')
      } else {
        setError(msg)
      }
    } finally {
      if (mountedRef.current) setSending(false)
    }
  }

  // 已登录 + 由按钮触发自动发送
  useEffect(() => {
    if (!show || !autoSend || autoStartedRef.current) return
    if (!configured || !loggedIn) return
    autoStartedRef.current = true
    void runSend()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, autoSend, configured, loggedIn])

  if (!show) return null

  const close = () => setShow(false)

  const handleSaveConfig = () => {
    const id = appId.trim()
    const secret = appSecret.trim()
    if (!id || !secret) {
      setError('请填写飞书 App ID 和 App Secret')
      return
    }
    saveFeishuConfig(id, secret)
    setConfigured(true)
    setEditingConfig(false)
    setError('')
    setStatusText('应用配置已保存，请登录飞书账号')
    refreshAuth()
  }

  const handleLogin = async () => {
    setError('')
    setStatusText('')
    setManual(null)
    setLoginBusy(true)
    try {
      const r = await startFeishuLogin((msg) => { if (mountedRef.current) setStatusText(msg) })
      if (r.manual) {
        setManual({ url: r.url, state: r.state, verifier: r.verifier })
        setStatusText('已打开飞书授权页面：登录并同意授权后，把浏览器地址栏的完整回调地址粘贴到下方')
        void openExternal(r.url).catch(() => {})
        return
      }
      if (!mountedRef.current) return
      refreshAuth()
      setStatusText('飞书登录成功')
      if (autoSend && !autoStartedRef.current && generatedHtml.trim()) {
        autoStartedRef.current = true
        void runSend()
      }
    } catch (e) {
      if (!mountedRef.current) return
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mountedRef.current) setLoginBusy(false)
    }
  }

  const handleManualSubmit = async () => {
    if (!manual) return
    if (!manualInput.trim()) {
      setError('请粘贴回调地址或授权码')
      return
    }
    setLoginBusy(true)
    setError('')
    try {
      await submitManualFeishuCallback(manualInput, manual.state, manual.verifier)
      if (!mountedRef.current) return
      setManual(null)
      setManualInput('')
      refreshAuth()
      setStatusText('飞书登录成功')
      if (autoSend && !autoStartedRef.current && generatedHtml.trim()) {
        autoStartedRef.current = true
        void runSend()
      }
    } catch (e) {
      if (!mountedRef.current) return
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mountedRef.current) setLoginBusy(false)
    }
  }

  const handleLogout = () => {
    clearFeishuAuth()
    setLoggedIn(false)
    setUserName('')
    setResult(null)
    setStatusText('已退出飞书登录')
  }

  const copyText = async (text: string, onDone: () => void) => {
    try {
      await navigator.clipboard.writeText(text)
      onDone()
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      onDone()
    }
  }

  const progressPercent = (() => {
    if (!progress) return 0
    if (progress.stage === 'convert') return 18
    if (progress.stage === 'create') return 8
    if (progress.stage === 'write') {
      const ratio = progress.total ? (progress.current || 0) / progress.total : 0
      return 20 + Math.round(ratio * 55)
    }
    if (progress.stage === 'image') {
      const ratio = progress.total ? (progress.current || 0) / progress.total : 0
      return 75 + Math.round(ratio * 22)
    }
    return 100
  })()

  const showSetup = !configured || editingConfig

  return (
    <div className="overlay" onClick={close}>
      <div
        className="dialog-card flex max-h-[90vh] w-[600px] max-w-[94vw] flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="dialog-header shrink-0">
          <div className="flex items-center gap-3">
            <span
              className="flex h-9 w-9 items-center justify-center rounded-[11px] text-white"
              style={{ background: `linear-gradient(180deg, #4f83ff, ${FEISHU_BLUE})`, boxShadow: '0 8px 16px -10px rgba(51,112,255,.8)' }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" />
              </svg>
            </span>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-app-text">发送到飞书文档</h2>
              <p className="mt-0.5 text-[11px] text-app-text-tertiary">将当前排版内容自动创建为飞书云文档</p>
            </div>
          </div>
          <button onClick={close} className="icon-btn h-8 w-8" title="关闭">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          {/* 1. 应用配置 */}
          {showSetup && (
            <div className="space-y-3">
              {!configured && (
                <div
                  className="rounded-[12px] border px-4 py-3 text-[12px] leading-relaxed text-app-text-secondary"
                  style={{ borderColor: 'rgba(51,112,255,.2)', background: 'rgba(51,112,255,.05)' }}
                >
                  <p className="flex items-center gap-1.5 font-semibold text-app-text">
                    <svg className="h-4 w-4" style={{ color: FEISHU_BLUE }} fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" /></svg>
                    首次使用需配置一个飞书自建应用（2 分钟，免费）
                  </p>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                    <li>打开 <button type="button" className="font-medium underline underline-offset-2" style={{ color: FEISHU_BLUE }} onClick={() => void openExternal('https://open.feishu.cn/app')}>飞书开放平台 → 创建企业自建应用</button></li>
                    <li>权限管理中添加：<code className="rounded bg-white/70 px-1">docx:document</code>（创建及编辑新版文档）、<code className="rounded bg-white/70 px-1">drive:drive</code>（上传图片）；推荐再加 <code className="rounded bg-white/70 px-1">docx:document.block:convert</code>（格式转换）与 <code className="rounded bg-white/70 px-1">offline_access</code>（自动续期）</li>
                    <li>安全设置 → 重定向 URL 添加：
                      <span className="mt-1 flex items-center gap-1.5">
                        <code className="flex-1 break-all rounded-md border bg-white px-2 py-1 font-mono text-[11px]" style={{ borderColor: 'var(--app-border)' }}>{FEISHU_REDIRECT_URI}</code>
                        <button
                          type="button"
                          className="btn btn-secondary !h-7 !px-2 !text-[11px]"
                          onClick={() => void copyText(FEISHU_REDIRECT_URI, () => { setConfigCopied(true); setTimeout(() => setConfigCopied(false), 1500) })}
                        >{configCopied ? '已复制' : '复制'}</button>
                      </span>
                    </li>
                    <li>版本管理与发布 → 创建版本并发布，可用范围选自己；在「凭证与基础信息」复制 App ID / App Secret 填到下方</li>
                  </ol>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-app-text-secondary">App ID</label>
                  <input
                    value={appId}
                    onChange={(e) => setAppId(e.target.value)}
                    placeholder="cli_xxxxxxxxxxxxxxxx"
                    className="input-base font-mono text-[12px]"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-medium text-app-text-secondary">App Secret</label>
                  <div className="flex items-center gap-2">
                    <input
                      type={showSecret ? 'text' : 'password'}
                      value={appSecret}
                      onChange={(e) => setAppSecret(e.target.value)}
                      placeholder="应用凭证 App Secret"
                      className="input-base flex-1 font-mono text-[12px]"
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <button type="button" className="btn btn-secondary" onClick={() => setShowSecret((v) => !v)}>
                      {showSecret ? '隐藏' : '显示'}
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <p className="text-[11px] leading-relaxed text-app-text-tertiary">
                  凭证仅以 AES 加密保存在本机浏览器存储中，不会上传到任何第三方服务器。
                </p>
                <div className="flex shrink-0 items-center gap-2">
                  {configured && (
                    <button type="button" className="btn btn-secondary" onClick={() => { setEditingConfig(false); setError('') }}>取消</button>
                  )}
                  <button type="button" className="btn btn-primary" onClick={handleSaveConfig}>保存配置</button>
                </div>
              </div>
            </div>
          )}

          {/* 2. 已配置但未登录：登录提示 */}
          {!showSetup && !loggedIn && (
            <div className="space-y-4">
              <div
                className="flex flex-col items-center rounded-[14px] border px-5 py-7 text-center"
                style={{ borderColor: 'var(--app-border)', background: 'linear-gradient(180deg,#fbfdff,#f2f7ff)' }}
              >
                <span
                  className="mb-3 flex h-12 w-12 items-center justify-center rounded-full text-white"
                  style={{ background: `linear-gradient(180deg, #4f83ff, ${FEISHU_BLUE})`, boxShadow: '0 10px 22px -12px rgba(51,112,255,.9)' }}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                  </svg>
                </span>
                <p className="text-[14px] font-semibold text-app-text">尚未登录飞书</p>
                <p className="mt-1.5 max-w-[380px] text-[12px] leading-relaxed text-app-text-secondary">
                  发送到飞书文档需要先使用你的飞书账号授权登录。点击下方按钮后会在浏览器中打开飞书授权页，同意授权后自动返回。
                </p>

                {manual ? (
                  <div className="mt-4 w-full text-left">
                    <p className="mb-1.5 text-[11px] font-medium text-app-text-secondary">① 如未自动打开授权页，请点击下方按钮：</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-secondary flex-1"
                        onClick={() => void openExternal(manual.url)}
                      >打开飞书授权页面</button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => void copyText(manual.url, () => {})}
                      >复制链接</button>
                    </div>
                    <p className="mb-1.5 mt-3 text-[11px] font-medium text-app-text-secondary">② 授权完成后，粘贴浏览器地址栏中的回调地址（或 code）：</p>
                    <div className="flex gap-2">
                      <input
                        value={manualInput}
                        onChange={(e) => setManualInput(e.target.value)}
                        placeholder="http://127.0.0.1:17890/callback?code=..."
                        className="input-base flex-1 font-mono text-[11px]"
                        spellCheck={false}
                      />
                      <button type="button" className="btn btn-primary shrink-0" disabled={loginBusy} onClick={() => void handleManualSubmit()}>
                        {loginBusy ? '登录中…' : '完成登录'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleLogin()}
                    disabled={loginBusy}
                    className="btn btn-primary mt-4 min-w-[190px]"
                    style={{ background: `linear-gradient(180deg, #4f83ff, ${FEISHU_BLUE})`, boxShadow: '0 10px 20px -12px rgba(51,112,255,.9)' }}
                  >
                    {loginBusy ? (
                      <>
                        <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" /><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
                        等待飞书授权…
                      </>
                    ) : (
                      <>
                        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4 20-7z" /></svg>
                        使用飞书账号登录
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-app-text-tertiary">{statusText}</span>
                <button type="button" className="btn btn-ghost !px-2" onClick={() => { setEditingConfig(true); setError('') }}>修改应用配置</button>
              </div>
            </div>
          )}

          {/* 3. 已登录：发送 */}
          {!showSetup && loggedIn && (
            <div className="space-y-4">
              <div
                className="flex items-center justify-between rounded-[12px] border px-3.5 py-2.5"
                style={{ borderColor: 'var(--app-border)', background: 'var(--app-hover)' }}
              >
                <span className="flex items-center gap-2 text-[12px] text-app-text-secondary">
                  <span className="h-2 w-2 rounded-full" style={{ background: '#10b981', boxShadow: '0 0 0 3px rgba(16,185,129,.16)' }} />
                  已登录飞书{userName ? `：${userName}` : ''}
                </span>
                <span className="flex items-center gap-1">
                  <button type="button" className="btn btn-ghost !h-7 !px-2 !text-[11px]" onClick={() => { setEditingConfig(true); setError('') }}>应用配置</button>
                  <button type="button" className="btn btn-ghost !h-7 !px-2 !text-[11px]" onClick={handleLogout}>退出登录</button>
                </span>
              </div>

              {!generatedHtml.trim() ? (
                <div className="rounded-[12px] border px-4 py-5 text-center text-[12px] text-app-text-secondary" style={{ borderColor: 'var(--app-border)', background: '#fbfdff' }}>
                  当前还没有排版预览内容。请先在中间面板点击「排版渲染」，生成结果后再发送到飞书文档。
                </div>
              ) : (
                <>
                  {!sending && !result && (
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[12px] leading-relaxed text-app-text-secondary">
                        将当前预览内容（标题、正文样式、列表、表格与图片）创建为新的飞书云文档。
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary shrink-0"
                        onClick={() => void runSend()}
                        style={{ background: `linear-gradient(180deg, #4f83ff, ${FEISHU_BLUE})`, boxShadow: '0 10px 20px -12px rgba(51,112,255,.9)' }}
                      >
                        发送到飞书文档
                      </button>
                    </div>
                  )}

                  {sending && (
                    <div className="rounded-[12px] border px-4 py-4" style={{ borderColor: 'var(--app-border)', background: '#fbfdff' }}>
                      <div className="mb-2 flex items-center justify-between text-[12px]">
                        <span className="flex items-center gap-2 font-medium text-app-text">
                          <svg className="h-3.5 w-3.5 animate-spin" style={{ color: FEISHU_BLUE }} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-25" /><path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
                          {progress?.message || '正在发送…'}
                        </span>
                        <span className="text-[11px] tabular-nums text-app-text-tertiary">
                          {progress?.current !== undefined && progress?.total ? `${progress.current} / ${progress.total}` : `${progressPercent}%`}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full" style={{ background: '#e3ecff' }}>
                        <div className="h-full rounded-full transition-all duration-300" style={{ width: `${Math.max(6, progressPercent)}%`, background: `linear-gradient(90deg, #5b91ff, ${FEISHU_BLUE})` }} />
                      </div>
                    </div>
                  )}

                  {result && (
                    <div
                      className="rounded-[12px] border px-4 py-3.5"
                      style={{ borderColor: 'rgba(16,185,129,.28)', background: 'linear-gradient(180deg,#f4fdf9,#ecfbf4)' }}
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-semibold text-app-text">已发送到飞书文档</p>
                          <p className="mt-0.5 truncate text-[12px] text-app-text-secondary" title={result.title}>{result.title}</p>
                          <p className="mt-1 text-[11px] text-app-text-tertiary">
                            {result.blockCount} 个内容块{result.imageCount > 0 ? ` · ${result.imageCount} 张图片已上传` : ''}
                            {result.imageFailed > 0 ? ` · ${result.imageFailed} 张图片上传失败已保留链接` : ''}
                            {result.mode === 'local' ? ' · 本地转换模式' : ''}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              className="btn btn-primary !h-8"
                              style={{ background: `linear-gradient(180deg, #4f83ff, ${FEISHU_BLUE})` }}
                              onClick={() => void openExternal(result.url)}
                            >打开飞书文档</button>
                            <button
                              type="button"
                              className="btn btn-secondary !h-8"
                              onClick={() => void copyText(result.url, () => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}
                            >{copied ? '已复制链接' : '复制链接'}</button>
                            <button type="button" className="btn btn-ghost !h-8" onClick={() => void runSend()}>重新发送</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 状态与错误 */}
          {showSetup && statusText && <p className="text-[11px] font-medium" style={{ color: FEISHU_BLUE }}>{statusText}</p>}
          {!showSetup && loggedIn && statusText && !result && <p className="text-[11px] font-medium" style={{ color: FEISHU_BLUE }}>{statusText}</p>}
          {error && (
            <div className="flex items-start gap-2 rounded-[10px] border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed text-rose-600">
              <svg className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" /></svg>
              <span className="flex-1">{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
