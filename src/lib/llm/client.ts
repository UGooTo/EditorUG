import type { ApiKeyConfig, ModelProvider } from '../../types'
import {
  getModel,
  getProvider,
  joinApiUrl,
  classifyImageModel,
  guessImageChannel,
  imageModelScore,
  looksLikeImageModel,
  YUGU_PRICING_URL,
  type ImageChannel,
  type ModelMeta,
} from './providers'
const DEFAULT_TIMEOUT_MS = 300 * 1000 // 300 秒网络超时（给 Agnes 等慢模型足够时间）
async function fetchWithTimeout(
  input: string,
  init: RequestInit & { timeout?: number } = {},
): Promise<Response> {
  const { timeout = DEFAULT_TIMEOUT_MS, signal, ...rest } = init
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => {
      controller.abort(new DOMException('请求超时', 'TimeoutError'))
    }, timeout)
    const combinedSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    fetch(input, { ...rest, signal: combinedSignal })
      .then((res) => {
        clearTimeout(timeoutId)
        resolve(res)
      })
      .catch((err) => {
        clearTimeout(timeoutId)
        reject(err)
      })
  })
}
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>
}
export interface StreamCallbacks {
  onToken: (token: string) => void
  /** 推理/思考内容（thinking mode 下输出） */
  onReasoning?: (token: string) => void
  /** 推理/思考结束，后续为正式内容 */
  onReasoningEnd?: () => void
  onDone: (fullText: string, finishReason?: string) => void
  onError: (error: Error) => void
}
export async function streamChat(
  provider: ModelProvider,
  config: ApiKeyConfig,
  messages: ChatMessage[],
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
  options?: { disableThinking?: boolean },
): Promise<void> {
  const model = getModel(provider.id, config.modelId)
  const body: Record<string, unknown> = {
    model: config.modelId,
    messages,
    stream: true,
    max_tokens: model?.maxTokens ?? 32768,
  }
  // 鱼骨API 中转站聚合了各家模型，统一不传 thinking 控制参数：
  // 部分模型不识别该参数会直接报错，排版任务依赖模型默认行为即可
  let response: Response
  try {
    response = await fetchWithTimeout(joinApiUrl(provider.apiBase, 'chat/completions'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    })
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return
    }
    callbacks.onError(new Error(`网络请求失败：${e instanceof Error ? e.message : '未知错误'}`))
    return
  }
  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    let errMsg = `API 错误 (${response.status})`
    try {
      const errJson = JSON.parse(errText)
      errMsg = errJson.error?.message || errMsg
    } catch {
      if (errText) errMsg += `: ${errText.slice(0, 200)}`
    }
    // 针对余额不足给出友好提示，携带 providerId 让上层显示具体模型
    if (/insufficient.?balance/i.test(errMsg) || /余额不足/i.test(errMsg) || /quota/i.test(errMsg)) {
      const provider = getProvider(config.providerId)
      const providerName = provider?.name || config.providerId
      callbacks.onError(new Error(`余额不足:${providerName}`))
    } else if (response.status === 401 || /invalid|incorrect.*api.?key|authentication.*fail/i.test(errMsg)) {
      const provider = getProvider(config.providerId)
      const providerName = provider?.name || config.providerId
      callbacks.onError(new Error(`密钥无效:${providerName}`))
    } else {
      callbacks.onError(new Error(errMsg))
    }
    return
  }
  if (!response.body) {
    callbacks.onError(new Error('响应体为空'))
    return
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let fullText = ''
  let buffer = ''
  let finishReason = ''
  try {
      // debug
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data: ')) continue
        const data = trimmed.slice(6)
        if (data === '[DONE]') {
          callbacks.onDone(fullText, finishReason || undefined)
          return
        }
        try {
          const json = JSON.parse(data)
          const choice = json.choices?.[0]
          const delta = choice?.delta
          const content = delta?.content
          const reasoningContent = delta?.reasoning_content
          if (choice?.finish_reason) {
            finishReason = choice.finish_reason
          }
          // 推理内容（thinking mode 下的思维链）
          if (reasoningContent) {
            callbacks.onReasoning?.(reasoningContent)
          }
          // 正式内容
          if (content) {
            // 首次出现正式内容时通知推理结束
            if (fullText === '') {
              callbacks.onReasoningEnd?.()
            }
            fullText += content
            callbacks.onToken(content)
          }
        } catch {
          // skip malformed chunks
        }
      }
    }
    callbacks.onDone(fullText, finishReason || undefined)
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      callbacks.onDone(fullText)
      return
    }
    callbacks.onError(e instanceof Error ? e : new Error('流式读取失败'))
  }
}
export async function chat(
  provider: ModelProvider,
  config: ApiKeyConfig,
  messages: ChatMessage[],
  signal?: AbortSignal,
): Promise<string> {
  const model = getModel(provider.id, config.modelId)
  const body: Record<string, unknown> = {
    model: config.modelId,
    messages,
    stream: false,
    max_tokens: model?.maxTokens ?? 32768,
  }
  const response = await fetch(joinApiUrl(provider.apiBase, 'chat/completions'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    if (/insufficient.?balance/i.test(errText) || /余额不足/i.test(errText) || /quota/i.test(errText)) {
      const provider = getProvider(config.providerId)
      throw new Error(`余额不足:${provider?.name || config.providerId}`)
    }
    throw new Error(`API 错误 (${response.status}): ${errText.slice(0, 200)}`)
  }
  const json = await response.json()
  return json.choices?.[0]?.message?.content || ''
}
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5)
}

/**
 * 拉取当前 Key 可用的模型 id 列表（GET /v1/models）
 */
async function fetchModelIds(provider: ModelProvider, apiKey: string): Promise<string[]> {
  const response = await fetchWithTimeout(joinApiUrl(provider.apiBase, 'models'), {
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: 30 * 1000,
  })
  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    let errMsg = `API 错误 (${response.status})`
    try {
      const errJson = JSON.parse(errText)
      errMsg = errJson.error?.message || errMsg
    } catch {
      if (errText) errMsg += `: ${errText.slice(0, 200)}`
    }
    if (response.status === 401 || /invalid|incorrect.*api.?key|authentication.*fail/i.test(errMsg)) {
      throw new Error(`密钥无效:${provider.name}`)
    }
    throw new Error(errMsg)
  }
  const json = await response.json()
  const ids: string[] = (json?.data || [])
    .map((m: { id?: string }) => m?.id)
    .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
  if (ids.length === 0) throw new Error('模型列表为空，请检查中转站配置')
  return ids
}

/** 中转站模型元信息缓存（/api/pricing 体积较大，本地缓存 12 小时） */
const PRICING_CACHE_KEY = 'gzh_pricing_meta'
const PRICING_TTL_MS = 12 * 60 * 60 * 1000

type PricingMetaMap = Record<string, { modelType?: string; endpoints: string[]; tags: string[] }>

/**
 * 拉取中转站公开的模型元信息（/api/pricing，无需 Key）。
 * 用于区分「文本模型」与「生图模型」——生图模型靠 supported_endpoint_types 精确判定。
 */
async function fetchPricingMeta(): Promise<PricingMetaMap> {
  try {
    const raw = localStorage.getItem(PRICING_CACHE_KEY)
    if (raw) {
      const cached = JSON.parse(raw) as { at: number; data: PricingMetaMap }
      if (cached?.at && Date.now() - cached.at < PRICING_TTL_MS && cached.data) return cached.data
    }
  } catch {
    // 缓存损坏则忽略，走网络
  }
  const res = await fetchWithTimeout(YUGU_PRICING_URL, { timeout: 30 * 1000 })
  if (!res.ok) throw new Error(`模型元信息拉取失败 (${res.status})`)
  const json = await res.json()
  const map: PricingMetaMap = {}
  for (const m of (json?.data || []) as Array<Record<string, unknown>>) {
    const id = m?.model_name
    if (typeof id !== 'string' || !id) continue
    map[id] = {
      modelType: typeof m.model_type === 'string' ? m.model_type : undefined,
      endpoints: Array.isArray(m.supported_endpoint_types)
        ? (m.supported_endpoint_types as string[])
        : [],
      tags: typeof m.tags === 'string' ? m.tags.split(',').filter(Boolean) : [],
    }
  }
  try {
    localStorage.setItem(PRICING_CACHE_KEY, JSON.stringify({ at: Date.now(), data: map }))
  } catch {
    // 存储超限不影响使用
  }
  return map
}

/** 文本模型列表中需要排除的供应商分类（这些模型不能用于排版/文案对话） */
const NON_CHAT_MODEL_TYPES = new Set(['图像', '音视频', '检索'])

export interface ModelCatalog {
  /** 当前 Key 可用的全部模型 id */
  availableIds: string[]
  /** 是否拿到了中转站元信息（false 表示生图模型靠名称兜底识别，可能有遗漏） */
  hasMetadata: boolean
  /** 元信息拉取失败时的原因（仅提示用） */
  metaWarning?: string
  /** 可用于排版 / 文案 / 识图的文本模型 */
  textModels: ModelMeta[]
  /** 可用于文生图的生图模型（已按推荐度排序，附建议通道） */
  imageModels: Array<ModelMeta & { channel: ImageChannel }>
}

/**
 * 拉取并分类模型目录：
 * - /v1/models   → 当前 Key 实际可用的模型（权威可用性）
 * - /api/pricing → 模型元信息，精确区分文本 / 生图
 * 两者取交集后分类，供配置弹窗下拉选择。
 */
export async function fetchModelCatalog(
  provider: ModelProvider,
  apiKey: string,
): Promise<ModelCatalog> {
  const availableIds = await fetchModelIds(provider, apiKey)

  let metaMap: PricingMetaMap | null = null
  let metaWarning: string | undefined
  try {
    metaMap = await fetchPricingMeta()
  } catch (e) {
    metaWarning = e instanceof Error ? e.message : '模型元信息拉取失败'
  }

  const textModels: ModelMeta[] = []
  const imageModels: Array<ModelMeta & { channel: ImageChannel }> = []

  for (const id of availableIds) {
    const meta = metaMap?.[id]
    if (meta) {
      const info: ModelMeta = { id, ...meta }
      const classified = classifyImageModel(info)
      if (classified.isImageGen && classified.channel) {
        imageModels.push({ ...info, channel: classified.channel })
        continue
      }
      if (meta.modelType && NON_CHAT_MODEL_TYPES.has(meta.modelType)) continue
      if (meta.endpoints.includes('Image recognition')) continue
      textModels.push(info)
      continue
    }
    // 无元信息：按名称兜底分类
    const info: ModelMeta = { id, endpoints: [], tags: [] }
    if (looksLikeImageModel(id)) {
      imageModels.push({ ...info, channel: guessImageChannel(id) })
    } else {
      textModels.push(info)
    }
  }

  // 生图模型排序：实测推荐的靠前，其次标准接口优先，最后按名称
  imageModels.sort((a, b) => {
    const sa = imageModelScore(a.id)
    const sb = imageModelScore(b.id)
    if (sa !== sb) return sa - sb
    if (a.channel !== b.channel) return a.channel === 'image' ? -1 : 1
    return a.id.localeCompare(b.id)
  })
  textModels.sort((a, b) => a.id.localeCompare(b.id))

  return { availableIds, hasMetadata: !!metaMap, metaWarning, textModels, imageModels }
}

export interface GenerateImageOptions {
  /** 图片尺寸，如 1024x1024（中转站支持则生效） */
  size?: string
  signal?: AbortSignal
  /** 优先尝试的生图通道；不传时按模型名自动推断 */
  channel?: ImageChannel
}

/** 判断是否为「换通道无用」的致命错误（密钥/余额问题重试也没意义） */
function isFatalImageError(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  if (e.name === 'AbortError') return true
  return e.message.startsWith('余额不足:') || e.message.startsWith('密钥无效:')
}

/**
 * 文生图（自动双通道）：
 * 1) 标准通道 POST /v1/images/generations（dall-e-3 / gpt-image / seedream / flux / qwen-image …）
 * 2) 对话式通道 POST /v1/chat/completions（gemini-*-image 等内联返回图片）
 * 先按模型特征决定尝试顺序，失败自动换另一条通道，最终报出两条通道的真实错误。
 */
export async function generateImage(
  provider: ModelProvider,
  config: ApiKeyConfig,
  prompt: string,
  options?: GenerateImageOptions,
): Promise<string> {
  const preferred = options?.channel ?? guessImageChannel(config.modelId)
  const order: ImageChannel[] = preferred === 'chat' ? ['chat', 'image'] : ['image', 'chat']
  const errors: string[] = []

  for (const channel of order) {
    try {
      return channel === 'image'
        ? await generateViaImagesApi(provider, config, prompt, options)
        : await generateImageViaChat(provider, config, prompt, options?.signal)
    } catch (e) {
      if (isFatalImageError(e)) throw e
      const label = channel === 'image' ? '标准生图接口' : '对话式出图'
      errors.push(`${label}：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }
  throw new Error(errors.join('；'))
}

/** 标准通道：POST /v1/images/generations */
async function generateViaImagesApi(
  provider: ModelProvider,
  config: ApiKeyConfig,
  prompt: string,
  options?: GenerateImageOptions,
): Promise<string> {
  const buildBody = (withExtras: boolean): Record<string, unknown> => {
    const body: Record<string, unknown> = { model: config.modelId, prompt, n: 1 }
    if (withExtras && options?.size) body.size = options.size
    if (withExtras && /dall-?e|gpt-image/i.test(config.modelId)) body.response_format = 'url'
    return body
  }

  const call = async (withExtras: boolean): Promise<Response> => {
    try {
      return await fetchWithTimeout(joinApiUrl(provider.apiBase, 'images/generations'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(buildBody(withExtras)),
        signal: options?.signal,
      })
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw e
      throw new Error(`网络请求失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
  }

  let response = await call(true)

  // 部分模型不接受 size / response_format：报错后去掉可选参数重试一次
  if (!response.ok && response.status === 400) {
    const firstText = await response.text().catch(() => '')
    if (/size|response_format|n\b|unsupported|invalid.*param|not support/i.test(firstText)) {
      response = await call(false)
    } else {
      throw new Error(extractImageError(firstText, 400))
    }
  }

  if (response.ok) {
    const json = await response.json().catch(() => null)
    const item = json?.data?.[0]
    if (item?.url) return item.url as string
    if (item?.b64_json) return `data:image/png;base64,${item.b64_json}` as string
    // 少数中转站把图片放在顶层 images 数组
    const firstImage = json?.images?.[0]
    if (typeof firstImage === 'string') {
      return firstImage.startsWith('http') ? firstImage : `data:image/png;base64,${firstImage}`
    }
    if (typeof firstImage?.url === 'string') return firstImage.url
    throw new Error('接口未返回图片数据')
  }

  const errText = await response.text().catch(() => '')
  throw new Error(mapImageError(errText, response.status, provider.name))
}

/** 解析标准生图接口的错误信息 */
function extractImageError(errText: string, status: number): string {
  let errMsg = `API 错误 (${status})`
  try {
    const errJson = JSON.parse(errText)
    errMsg = errJson.error?.message || errJson.message || errMsg
  } catch {
    if (errText) errMsg += `: ${errText.slice(0, 200)}`
  }
  return errMsg
}

/** 把上游错误映射成带前缀的友好错误（供上层弹余额/密钥提示） */
function mapImageError(errText: string, status: number, providerName: string): string {
  const errMsg = extractImageError(errText, status)
  if (/insufficient.?balance/i.test(errMsg) || /余额不足/i.test(errMsg) || /quota/i.test(errMsg)) {
    return `余额不足:${providerName}`
  }
  if (status === 401 || /invalid|incorrect.*api.?key|authentication.*fail/i.test(errMsg)) {
    return `密钥无效:${providerName}`
  }
  return errMsg
}

/**
 * 对话式通道：部分多模态生图模型（如 gemini-*-image）通过 chat/completions
 * 返回 markdown 图片（![...](url)）、<img>、裸链接或 base64 data URL
 */
async function generateImageViaChat(
  provider: ModelProvider,
  config: ApiKeyConfig,
  prompt: string,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetchWithTimeout(joinApiUrl(provider.apiBase, 'chat/completions'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.modelId,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
    }),
    signal,
  })
  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    throw new Error(mapImageError(errText, response.status, provider.name))
  }
  const json = await response.json()
  const message = json.choices?.[0]?.message
  // 兼容 content 为数组的多模态返回（[{type:'image_url', image_url:{url}}]）
  const parts: unknown[] = Array.isArray(message?.content) ? message.content : [message?.content]
  for (const part of parts) {
    if (part && typeof part === 'object') {
      const url = (part as { image_url?: { url?: string } }).image_url?.url
      if (typeof url === 'string' && url) return url
      continue
    }
    const content = typeof part === 'string' ? part : ''
    if (!content) continue
    const mdMatch = content.match(/!\[[^\]]*\]\((\S+?)\)/)
    if (mdMatch) return mdMatch[1]
    const imgMatch = content.match(/<img[^>]+src=["'](\S+?)["']/i)
    if (imgMatch) return imgMatch[1]
    const urlMatch = content.match(/https?:\/\/\S+?\.(?:png|jpe?g|webp|gif)(?:\?\S*)?/i)
    if (urlMatch) return urlMatch[0]
    const dataMatch = content.match(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/i)
    if (dataMatch) return dataMatch[0]
  }
  throw new Error('模型未返回图片，请确认该模型是否为生图模型')
}

