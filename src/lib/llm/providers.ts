import type { ModelProvider, ModelOption } from '../../types'

/** 鱼骨API 中转站（唯一供应商）：文本与生图共用一个 Key */
export const YUGU_PROVIDER_ID = 'yugu'

/** 中转站基础地址（OpenAI 兼容协议） */
export const YUGU_API_BASE = 'https://api.ugooto-ai.com/v1'

/** 中转站定价/模型元信息接口（公开，无需 Key），用于区分文本模型与生图模型 */
export const YUGU_PRICING_URL = 'https://api.ugooto-ai.com/api/pricing'

/** 默认文本模型（可在配置弹窗中自定义） */
export const DEFAULT_TEXT_MODEL = 'deepseek-v4-flash'

/** 生图模型默认留空：必须由用户在「从模型库拉取」的结果中显式选择，不再预设优先模型 */
export const DEFAULT_IMAGE_MODEL = ''

/** 常用文本模型建议（仅输入提示，实际以中转站模型库为准） */
const SUGGESTED_MODELS: ModelOption[] = [
  {
    id: 'deepseek-v4-flash',
    name: 'DeepSeek V4 Flash',
    maxTokens: 32768,
    supportsVision: false,
    supportsThinking: true,
    costPer1kInput: 0.0011,
    costPer1kOutput: 0.0021,
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    maxTokens: 32768,
    supportsVision: false,
    supportsThinking: true,
    costPer1kInput: 0.004,
    costPer1kOutput: 0.016,
  },
  {
    id: 'kimi-k2.6',
    name: 'Kimi K2.6',
    maxTokens: 32768,
    supportsVision: true,
    supportsThinking: true,
    costPer1kInput: 0.008,
    costPer1kOutput: 0.032,
  },
  {
    id: 'ugooto-global',
    name: 'UGooTo-AI 全球大模型集成',
    maxTokens: 4096,
    supportsVision: true,
    supportsThinking: true,
    costPer1kInput: 0.002,
    costPer1kOutput: 0.002,
  },
]

export const PROVIDERS: ModelProvider[] = [
  {
    id: YUGU_PROVIDER_ID,
    name: '鱼骨API',
    apiBase: YUGU_API_BASE,
    supportsVision: true,
    imageFormat: 'image_url',
    models: SUGGESTED_MODELS,
  },
]

export function getProvider(providerId: string): ModelProvider | undefined {
  return PROVIDERS.find((p) => p.id === providerId)
}

export function getModel(providerId: string, modelId: string): ModelOption | undefined {
  const provider = getProvider(providerId)
  return provider?.models.find((m) => m.id === modelId)
}

/** 拼接中转站接口地址：base + 相对路径 */
export function joinApiUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

// ---------------------------------------------------------------------------
// 模型分类：区分「文本模型」与「生图模型」
// ---------------------------------------------------------------------------

/** 生图通道：image = 标准 /v1/images/generations；chat = 对话式出图（/v1/chat/completions 内联返回图片） */
export type ImageChannel = 'image' | 'chat'

/**
 * 走标准文生图接口（POST /v1/images/generations）的端点类型。
 * 来源：中转站 /api/pricing 的 supported_endpoint_types 字段
 */
const NATIVE_IMAGE_ENDPOINTS = new Set([
  'image-generation',
  'images-generations',
  'dall-e-3',
  'openai-绘图',
])

/**
 * 非文生图的图像模型端点（图生图编辑、语音/视频特化、MJ 操作类等）。
 * 这些模型即使 model_type 是「图像」也不应出现在生图模型候选里。
 */
const EXCLUDED_IMAGE_ENDPOINTS = new Set([
  'Image recognition',
  'MJ action',
  'MJ blend',
  'MJ describe',
  'MJ modal',
  'Image template',
  'openai-编辑',
  'image-edit',
  'aigc-image',
  'omni-image',
])

/** 对话式出图模型名特征（多模态模型通过 chat 通道返回图片） */
const CHAT_IMAGE_NAME_RE = /(?:^|[-_.])(?:image|imagen)(?:$|[-_.])|-image$|image-preview$/i

/** 生图模型名特征兜底（当拿不到中转站元信息时用于粗筛） */
const IMAGE_NAME_HINT_RE =
  /dall-?e|gpt-image|seedream|seededit|flux|stable-?diffusion|sdxl|midjourney|^mj_|imagen|qwen-image|wan[\d.]*-image|kolors|cogview|z-image|ideogram|recraft|grok-imagine|nano-banana|gemini-[\d.]+-.*image|image-generation|hunyuan-image|doubao-seedream/i

/** 模型元信息（来自中转站 /api/pricing + /v1/models） */
export interface ModelMeta {
  id: string
  /** 供应商分类：对话 / 图像 / 音视频 / 检索 */
  modelType?: string
  /** 支持的接入端点类型，如 ['image-generation'] */
  endpoints: string[]
  /** 模型标签，如 ['绘画', '异步'] */
  tags: string[]
}

/** 判断模型是否为「可用于文生图」的生图模型，并给出应走的通道 */
export function classifyImageModel(
  meta: Pick<ModelMeta, 'id' | 'modelType' | 'endpoints' | 'tags'>,
): { isImageGen: boolean; channel?: ImageChannel } {
  const { id, modelType, endpoints, tags } = {
    modelType: meta.modelType,
    endpoints: meta.endpoints ?? [],
    tags: meta.tags ?? [],
    id: meta.id,
  }

  const hasEndpoint = (name: string) => endpoints.some((e) => e.toLowerCase() === name.toLowerCase())

  // 1) 标准文生图接口（优先判定：gpt-image / grok-imagine 等同时带编辑端点，仍可文生图）
  if (endpoints.some((e) => NATIVE_IMAGE_ENDPOINTS.has(e))) {
    return { isImageGen: true, channel: 'image' }
  }

  // 2) 排除项：仅支持图生图编辑、MJ 操作类、识图类等非文生图模型
  if (endpoints.some((e) => EXCLUDED_IMAGE_ENDPOINTS.has(e))) {
    return { isImageGen: false }
  }

  const isPainting = tags.includes('绘画') || modelType === '图像'

  // 3) 多模态对话式出图（gemini-*-image 等，走 chat 通道并内联返回图片）
  if (isPainting && CHAT_IMAGE_NAME_RE.test(id) && (hasEndpoint('openai') || hasEndpoint('gemini'))) {
    return { isImageGen: true, channel: 'chat' }
  }

  // 4) 无元信息时的名称兜底
  if (endpoints.length === 0 && modelType === undefined && IMAGE_NAME_HINT_RE.test(id)) {
    const channel: ImageChannel = CHAT_IMAGE_NAME_RE.test(id) && /gemini/i.test(id) ? 'chat' : 'image'
    return { isImageGen: true, channel }
  }

  return { isImageGen: false }
}

/** 名称兜底：模型中是否像生图模型（用于元信息缺失场景） */
export function looksLikeImageModel(modelId: string): boolean {
  return IMAGE_NAME_HINT_RE.test(modelId)
}

/**
 * 推荐生图模型（已实测可用，按稳定性/性价比排序）。
 * 用于列表排序加权与默认选中，避免默认落到冷门模型上。
 * 注意：Kimi 系列全部是对话模型，没有任何生图能力，不可列为生图模型。
 */
export const RECOMMENDED_IMAGE_MODELS = [
  'doubao-seedream-4-0-250828',
  'doubao-seedream-4-5-251128',
  'doubao-seedream-5-0-260128',
  'gpt-image-1.5',
  'gpt-image-2',
  'qwen-image-3.0',
  'gemini-3-pro-image',
  'flux-1.1-pro',
]

/** 排序权重：推荐模型靠前，未收录的排在最后 */
export function imageModelScore(modelId: string): number {
  const i = RECOMMENDED_IMAGE_MODELS.indexOf(modelId)
  return i === -1 ? RECOMMENDED_IMAGE_MODELS.length : i
}

/** 是否为推荐生图模型（列表里打标用） */
export function isRecommendedImageModel(modelId: string): boolean {
  return RECOMMENDED_IMAGE_MODELS.includes(modelId)
}

/** 根据模型名推断优先尝试的生图通道 */
export function guessImageChannel(modelId: string): ImageChannel {
  return /gemini-[\d.]+-.*image|nano-banana/i.test(modelId) ? 'chat' : 'image'
}
