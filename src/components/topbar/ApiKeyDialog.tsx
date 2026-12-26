import { useState, useEffect, useMemo, useCallback } from 'react'
import { useSettingsStore } from '../../store/useSettingsStore'
import { PROVIDERS, YUGU_PROVIDER_ID, isRecommendedImageModel, type ImageChannel } from '../../lib/llm/providers'
import { fetchModelCatalog, type ModelCatalog } from '../../lib/llm/client'
import { getApiKey } from '../../lib/storage/crypto'

/** 生图通道展示名 */
const CHANNEL_LABEL: Record<ImageChannel, string> = {
  image: '标准生图接口',
  chat: '对话式出图',
}

export function ApiKeyDialog() {
  const show = useSettingsStore((s) => s.showApiKeyDialog)
  const setShow = useSettingsStore((s) => s.setShowApiKeyDialog)
  const providerId = useSettingsStore((s) => s.providerId)
  const modelId = useSettingsStore((s) => s.modelId)
  const imageModelId = useSettingsStore((s) => s.imageModelId)
  const apiKey = useSettingsStore((s) => s.apiKey)
  const saveKey = useSettingsStore((s) => s.saveKey)
  const removeKey = useSettingsStore((s) => s.removeKey)

  const [inputKey, setInputKey] = useState(apiKey)
  const [showKey, setShowKey] = useState(false)
  const [textModel, setTextModel] = useState(modelId)
  const [imageModel, setImageModel] = useState(imageModelId)
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null)
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null)
  const [manualText, setManualText] = useState(false)
  const [manualImage, setManualImage] = useState(false)

  const provider = PROVIDERS[0]

  const loadCatalog = useCallback(
    async (key: string, silent = false) => {
      if (!key) {
        if (!silent) setStatus({ kind: 'err', text: '请先填写 API Key 再拉取模型列表' })
        return
      }
      setLoading(true)
      if (!silent) setStatus({ kind: 'info', text: '正在拉取模型库…' })
      try {
        const result = await fetchModelCatalog(provider, key)
        setCatalog(result)
        const { imageModels, textModels } = result
        // 自动纠正：已保存的模型若不在生图模型里，切换为第一个可用生图模型
        setImageModel((prev) =>
          prev && imageModels.some((m) => m.id === prev) ? prev : imageModels[0]?.id || '',
        )
        setTextModel((prev) => (prev && !textModels.some((m) => m.id === prev) ? '' : prev))
        setStatus({
          kind: 'ok',
          text: result.hasMetadata
            ? `已识别 ${textModels.length} 个文本模型、${imageModels.length} 个生图模型`
            : `已拉取 ${result.availableIds.length} 个模型（元信息不可用，生图模型按名称识别${imageModels.length}个）`,
        })
      } catch (e) {
        setCatalog(null)
        setStatus({ kind: 'err', text: `拉取失败: ${e instanceof Error ? e.message : '未知错误'}` })
      } finally {
        setLoading(false)
      }
    },
    [provider],
  )

  // 弹窗打开时加载已保存配置，并自动拉取模型库
  useEffect(() => {
    if (!show) return
    const stored = getApiKey(providerId || YUGU_PROVIDER_ID)
    const key = stored?.apiKey || ''
    setInputKey(key)
    setTextModel(stored?.modelId || modelId || provider.models[0].id)
    setImageModel(stored?.imageModelId || imageModelId || '')
    setCatalog(null)
    setStatus(null)
    setManualText(false)
    setManualImage(false)
    if (key) void loadCatalog(key, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show])

  const imageModels = catalog?.imageModels ?? []
  const textModels = catalog?.textModels ?? []

  /** 模型名不在库里时，回退到手动输入，避免已有配置被清空 */
  const textNotInList = !!textModel && !!catalog && !textModels.some((m) => m.id === textModel)
  const imageNotInList = !!imageModel && !!catalog && !imageModels.some((m) => m.id === imageModel)
  const textManual = manualText || textNotInList
  const imageManual = manualImage || imageNotInList

  const selectedImageMeta = useMemo(
    () => imageModels.find((m) => m.id === imageModel),
    [imageModels, imageModel],
  )

  if (!show) return null

  const handleSave = () => {
    const key = inputKey.trim()
    const pid = providerId || YUGU_PROVIDER_ID
    if (!key) {
      removeKey(pid)
    } else {
      saveKey(pid, textModel.trim() || provider.models[0].id, key, imageModel.trim())
    }
    setShow(false)
  }

  /** Key 填好后失焦即自动拉取，减少一次点击 */
  const handleKeyBlur = () => {
    const key = inputKey.trim()
    if (key && !catalog && !loading) void loadCatalog(key, true)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={() => setShow(false)}>
      <div
        className="max-h-[88vh] w-[500px] overflow-y-auto rounded-2xl bg-app-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-medium text-app-text">API 配置 · {provider.name}</h2>
          <button
            onClick={() => setShow(false)}
            className="text-app-text-tertiary transition hover:text-app-text"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-app-border bg-app-hover px-3 py-2 text-[10px] leading-relaxed text-app-text-secondary">
            鱼骨API 中转站：<span className="font-mono">https://api.ugooto-ai.com</span>
            ，一个 Key 同时用于<strong>文本处理</strong>与<strong>AI 配图</strong>。填入 Key
            后点「拉取模型库」，文本模型与生图模型会分别自动分类。
          </div>

          {/* API Key */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-app-text-secondary">API Key</label>
            <div className="flex items-center gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                onBlur={handleKeyBlur}
                placeholder="输入鱼骨API的 Key（sk-...）"
                className="flex-1 rounded-lg border border-app-border bg-app-surface px-3 py-2 text-xs text-app-text outline-none focus:border-app-accent"
              />
              <button
                onClick={() => setShowKey(!showKey)}
                className="rounded-lg border border-app-border px-3 py-2 text-xs text-app-text-secondary hover:bg-app-hover"
              >
                {showKey ? '隐藏' : '显示'}
              </button>
              <button
                onClick={() => void loadCatalog(inputKey.trim())}
                disabled={loading || !inputKey.trim()}
                className="shrink-0 rounded-lg border border-app-border px-3 py-2 text-xs font-medium text-app-text-secondary transition hover:bg-app-hover hover:text-app-text disabled:opacity-40"
                title="从鱼骨API 拉取可用模型并按文本/生图自动分类"
              >
                {loading ? '拉取中…' : '拉取模型库'}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-app-text-tertiary">
              Key 使用浏览器指纹加密后存储在本地，不会上传到任何服务器。
            </p>
          </div>

          {/* 文本模型 */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-medium text-app-text-secondary">
                文本模型（排版 / 文案 / 识图）
              </label>
              <button
                onClick={() => setManualText((v) => !v)}
                className="text-[10px] text-app-text-tertiary underline decoration-dotted transition hover:text-app-text"
              >
                {textManual ? '改为列表选择' : '手动输入'}
              </button>
            </div>
            {textManual ? (
              <input
                value={textModel}
                onChange={(e) => setTextModel(e.target.value)}
                placeholder="模型名，如 deepseek-v4-flash"
                className="w-full rounded-lg border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-app-text outline-none focus:border-app-accent"
              />
            ) : (
              <select
                value={textModel}
                onChange={(e) => setTextModel(e.target.value)}
                disabled={textModels.length === 0}
                className="w-full rounded-lg border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-app-text outline-none focus:border-app-accent disabled:opacity-50"
              >
                {textModels.length === 0 && <option value={textModel}>{textModel || '请先拉取模型库'}</option>}
                {textModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                    {m.endpoints.includes('openai') && m.tags.includes('识图') ? '（支持识图）' : ''}
                  </option>
                ))}
              </select>
            )}
            <p className="mt-1.5 text-[10px] text-app-text-tertiary">
              {catalog
                ? `已从模型库识别 ${textModels.length} 个对话模型；若要用于「参考图生成主题」，请选择支持识图的多模态模型。`
                : '尚未拉取模型库，可手动输入模型名。'}
            </p>
          </div>

          {/* 生图模型 */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-medium text-app-text-secondary">
                生图模型（AI 配图）
              </label>
              <button
                onClick={() => setManualImage((v) => !v)}
                className="text-[10px] text-app-text-tertiary underline decoration-dotted transition hover:text-app-text"
              >
                {imageManual ? '改为列表选择' : '手动输入'}
              </button>
            </div>
            {imageManual ? (
              <input
                list="yugu-image-models"
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
                placeholder="模型名，如 doubao-seedream-4-0-250828"
                className="w-full rounded-lg border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-app-text outline-none focus:border-app-accent"
              />
            ) : (
              <select
                value={imageModel}
                onChange={(e) => setImageModel(e.target.value)}
                disabled={imageModels.length === 0}
                className="w-full rounded-lg border border-app-border bg-app-surface px-3 py-2 font-mono text-xs text-app-text outline-none focus:border-app-accent disabled:opacity-50"
              >
                {imageModels.length === 0 && (
                  <option value={imageModel}>{imageModel || '请先拉取模型库'}</option>
                )}
                {(['image', 'chat'] as ImageChannel[]).map((ch) => {
                  const group = imageModels.filter((m) => m.channel === ch)
                  if (group.length === 0) return null
                  return (
                    <optgroup key={ch} label={`${CHANNEL_LABEL[ch]}（${group.length}）`}>
                      {group.map((m) => (
                        <option key={m.id} value={m.id}>
                          {isRecommendedImageModel(m.id) ? '★ ' : ''}
                          {m.id}
                        </option>
                      ))}
                    </optgroup>
                  )
                })}
              </select>
            )}
            <datalist id="yugu-image-models">
              {imageModels.map((m) => (
                <option key={m.id} value={m.id} />
              ))}
            </datalist>
            <p className="mt-1.5 text-[10px] text-app-text-tertiary">
              {catalog ? (
                <>
                  已从模型库识别 {imageModels.length} 个生图模型（按
                  <span className="font-mono"> supported_endpoint_types </span>
                  精确分类，图生图编辑类与 MJ 操作类已排除）。
                  {selectedImageMeta && (
                    <>
                      {' '}当前模型走
                      <strong>{CHANNEL_LABEL[selectedImageMeta.channel]}</strong>。
                    </>
                  )}
                </>
              ) : (
                '尚未拉取模型库；生图模型必须从中转站模型库中选择，请不要使用对话模型。'
              )}
            </p>
          </div>

          {status && (
            <p
              className={`text-[10px] ${
                status.kind === 'ok'
                  ? 'text-app-accent'
                  : status.kind === 'err'
                    ? 'text-red-500'
                    : 'text-app-text-tertiary'
              }`}
            >
              {status.text}
              {catalog?.metaWarning && status.kind === 'ok' ? `（${catalog.metaWarning}）` : ''}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={() => setShow(false)}
            className="rounded-lg border border-app-border px-4 py-2 text-xs text-app-text-secondary hover:bg-app-hover"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={!inputKey.trim() && !apiKey}
            className="rounded-lg bg-app-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-30"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
