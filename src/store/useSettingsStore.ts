import { create } from 'zustand'
import type { ApiKeyConfig } from '../types'
import { getApiKey, getSelectedProvider, setSelectedProvider, saveApiKey, deleteApiKey, saveSecret, getSecret, deleteSecret } from '../lib/storage/crypto'
import { getProvider, DEFAULT_TEXT_MODEL, DEFAULT_IMAGE_MODEL, YUGU_PROVIDER_ID } from '../lib/llm/providers'

/** 历史上被误设为生图模型的对话模型，加载时自动清理 */
const IMAGE_MODEL_RETIRED = new Set(['kimi-latest', 'kimi-k2.6', 'kimi-k2.5'])

interface SettingsState {
  providerId: string
  modelId: string
  imageModelId: string
  apiKey: string
  isKeyValid: boolean
  showApiKeyDialog: boolean
  showCustomThemeDialog: boolean
  showBalanceAlert: boolean
  showImgbbDialog: boolean
  showFeishuDialog: boolean
  feishuAutoSend: boolean
  imgbbKey: string
  imgbbExpiration: number
  balanceAlertMessage: string
  keyVersion: number

  loadSettings: () => void
  setProvider: (providerId: string) => void
  saveKey: (providerId: string, modelId: string, apiKey: string, imageModelId?: string) => void
  removeKey: (providerId: string) => void
  setShowApiKeyDialog: (show: boolean) => void
  setShowCustomThemeDialog: (show: boolean) => void
  setShowBalanceAlert: (show: boolean, message?: string) => void
  getApiKeyConfig: () => ApiKeyConfig | null
  getHtmlRenderConfig: () => ApiKeyConfig | null
  getVisionConfig: () => ApiKeyConfig | null
  getImageGenConfig: () => ApiKeyConfig | null
  loadImgbbConfig: () => void
  saveImgbbConfig: (apiKey: string, expiration: number) => void
  clearImgbbConfig: () => void
  setShowImgbbDialog: (show: boolean) => void
  setShowFeishuDialog: (show: boolean, autoSend?: boolean) => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  providerId: YUGU_PROVIDER_ID,
  modelId: DEFAULT_TEXT_MODEL,
  imageModelId: DEFAULT_IMAGE_MODEL,
  apiKey: '',
  isKeyValid: false,
  showApiKeyDialog: false,
  showCustomThemeDialog: false,
  showBalanceAlert: false,
  balanceAlertMessage: '',
  showImgbbDialog: false,
  showFeishuDialog: false,
  feishuAutoSend: false,
  imgbbKey: '',
  imgbbExpiration: 0,
  keyVersion: 0,

  loadSettings: () => {
    const providerId = getSelectedProvider()
    const stored = getApiKey(providerId)
    if (stored) {
      // Auto-upgrade deprecated models
      const oldModels = ['deepseek-chat', 'deepseek-reasoner', 'moonshot-v1-8k', 'moonshot-v1-32k', 'kimi-k2.5']
      const upgradeMap: Record<string, string> = {
        'deepseek-chat': DEFAULT_TEXT_MODEL,
        'deepseek-reasoner': DEFAULT_TEXT_MODEL,
        'moonshot-v1-8k': 'kimi-k2.6',
        'moonshot-v1-32k': 'kimi-k2.6',
        'kimi-k2.5': 'kimi-k2.6',
      }
      const modelId = oldModels.includes(stored.modelId)
        ? upgradeMap[stored.modelId] || stored.modelId
        : stored.modelId
      // 旧版把对话模型 kimi-latest 当作生图模型，清掉后由用户从模型库中重新选择
      const storedImage = stored.imageModelId || ''
      const imageModelId = IMAGE_MODEL_RETIRED.has(storedImage) ? '' : storedImage
      if (imageModelId !== storedImage) saveApiKey(providerId, modelId, stored.apiKey, '')
      if (modelId !== stored.modelId) saveApiKey(providerId, modelId, stored.apiKey)
      set({
        providerId,
        modelId,
        imageModelId,
        apiKey: stored.apiKey,
        isKeyValid: stored.apiKey.length > 0,
      })
    } else {
      const provider = getProvider(providerId)
      set({
        providerId,
        modelId: provider?.models[0]?.id || DEFAULT_TEXT_MODEL,
        imageModelId: DEFAULT_IMAGE_MODEL,
        apiKey: '',
        isKeyValid: false,
      })
    }
  },

  setProvider: (providerId: string) => {
    setSelectedProvider(providerId)
    const stored = getApiKey(providerId)
    const provider = getProvider(providerId)
    if (stored) {
      set({
        providerId,
        modelId: stored.modelId,
        imageModelId: stored.imageModelId || DEFAULT_IMAGE_MODEL,
        apiKey: stored.apiKey,
        isKeyValid: stored.apiKey.length > 0,
      })
    } else {
      set({
        providerId,
        modelId: provider?.models[0]?.id || DEFAULT_TEXT_MODEL,
        imageModelId: DEFAULT_IMAGE_MODEL,
        apiKey: '',
        isKeyValid: false,
      })
    }
  },

  saveKey: (providerId, modelId, apiKey, imageModelId) => {
    saveApiKey(providerId, modelId, apiKey, imageModelId)
    set({
      providerId,
      modelId,
      imageModelId: imageModelId || DEFAULT_IMAGE_MODEL,
      apiKey,
      isKeyValid: apiKey.length > 0,
      keyVersion: get().keyVersion + 1,
    })
  },

  removeKey: (providerId) => {
    deleteApiKey(providerId)
    set({ apiKey: '', isKeyValid: false, keyVersion: get().keyVersion + 1 })
  },

  setShowApiKeyDialog: (show) => set({ showApiKeyDialog: show }),
  setShowCustomThemeDialog: (show) => set({ showCustomThemeDialog: show }),
  setShowBalanceAlert: (show, message) => set({ showBalanceAlert: show, balanceAlertMessage: message || '' }),
  setShowImgbbDialog: (show) => set({ showImgbbDialog: show }),
  setShowFeishuDialog: (show, autoSend = false) => set({ showFeishuDialog: show, feishuAutoSend: show ? autoSend : false }),

  loadImgbbConfig: () => {
    const apiKey = getSecret('imgbb_api_key') || ''
    const expirationStr = getSecret('imgbb_expiration') || '0'
    set({ imgbbKey: apiKey, imgbbExpiration: parseInt(expirationStr) || 0 })
  },
  saveImgbbConfig: (apiKey, expiration) => {
    saveSecret('imgbb_api_key', apiKey)
    saveSecret('imgbb_expiration', String(expiration))
    set({ imgbbKey: apiKey, imgbbExpiration: expiration })
  },
  clearImgbbConfig: () => {
    deleteSecret('imgbb_api_key')
    deleteSecret('imgbb_expiration')
    set({ imgbbKey: '', imgbbExpiration: 0 })
  },

  // 鱼骨API 统一配置：一个 Key 同时服务文本与生图
  getApiKeyConfig: () => {
    const state = get()
    if (!state.apiKey) return null
    return {
      providerId: state.providerId,
      modelId: state.modelId,
      apiKey: state.apiKey,
    }
  },

  // HTML 排版渲染：使用文本模型
  getHtmlRenderConfig: (): ApiKeyConfig | null => {
    return get().getApiKeyConfig()
  },

  // 图片识别（参考图生成主题）：同样走文本模型（需选择多模态模型）
  getVisionConfig: (): ApiKeyConfig | null => {
    return get().getApiKeyConfig()
  },

  // AI 配图（文生图）：使用生图模型；未选择生图模型时返回 null，由 UI 引导去配置
  getImageGenConfig: (): ApiKeyConfig | null => {
    const state = get()
    if (!state.apiKey) return null
    if (!state.imageModelId) return null
    return {
      providerId: state.providerId,
      modelId: state.imageModelId,
      apiKey: state.apiKey,
    }
  },
}))
