import { getSecret, saveSecret, deleteSecret } from '../storage/crypto'
import { isTauri, openExternal, tauriInvoke } from '../platform'
import { htmlToFeishuBlocks, type FeishuBlock } from './htmlToBlocks'

/** 飞书开放平台 OAuth 与云文档 API 客户端 */

export const FEISHU_OAUTH_PORT = 17890
export const FEISHU_REDIRECT_URI = `http://127.0.0.1:${FEISHU_OAUTH_PORT}/callback`

const AUTHORIZE_URL = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize'
const TOKEN_URL = 'https://open.feishu.cn/open-apis/authen/v2/oauth/token'
const API_BASE = 'https://open.feishu.cn/open-apis'

const K = {
  appId: 'feishu_app_id',
  appSecret: 'feishu_app_secret',
  accessToken: 'feishu_access_token',
  refreshToken: 'feishu_refresh_token',
  expiry: 'feishu_token_expiry',
  userName: 'feishu_user_name',
}

export interface FeishuConfig {
  appId: string
  appSecret: string
}

export function getFeishuConfig(): FeishuConfig {
  return {
    appId: getSecret(K.appId) || '',
    appSecret: getSecret(K.appSecret) || '',
  }
}

export function isFeishuConfigured(): boolean {
  const { appId, appSecret } = getFeishuConfig()
  return !!(appId && appSecret)
}

export function saveFeishuConfig(appId: string, appSecret: string): void {
  saveSecret(K.appId, appId.trim())
  saveSecret(K.appSecret, appSecret.trim())
}

export function getFeishuAuthInfo(): { loggedIn: boolean; userName: string; expiresAt: number; hasToken: boolean } {
  const token = getSecret(K.accessToken)
  const expiry = Number(getSecret(K.expiry) || '0')
  const userName = getSecret(K.userName) || ''
  return {
    loggedIn: !!token && expiry - 30_000 > Date.now(),
    hasToken: !!token,
    userName,
    expiresAt: expiry,
  }
}

export function clearFeishuAuth(): void {
  deleteSecret(K.accessToken)
  deleteSecret(K.refreshToken)
  deleteSecret(K.expiry)
  deleteSecret(K.userName)
}

/* ------------------------------------------------------------------ */
/* OAuth（PKCE + 授权码）                                                */
/* ------------------------------------------------------------------ */

function base64Url(bytes: Uint8Array): string {
  let s = ''
  bytes.forEach((b) => { s += String.fromCharCode(b) })
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export interface FeishuAuthRequest {
  url: string
  state: string
  verifier: string
}

export async function createFeishuAuthRequest(): Promise<FeishuAuthRequest> {
  const { appId } = getFeishuConfig()
  if (!appId) throw new Error('请先配置飞书 App ID 与 App Secret')
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = base64Url(new Uint8Array(digest))
  const state = base64Url(crypto.getRandomValues(new Uint8Array(12)))
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: FEISHU_REDIRECT_URI,
    response_type: 'code',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  return { url: `${AUTHORIZE_URL}?${params.toString()}`, state, verifier }
}

export function parseOAuthCallback(input: string): { code?: string; state?: string; error?: string } {
  const raw = input.trim()
  if (!raw) return {}
  if (!raw.includes('=')) return { code: raw }
  try {
    const query = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw
    const params = new URLSearchParams(query.split('#')[0])
    return {
      code: params.get('code') || undefined,
      state: params.get('state') || undefined,
      error: params.get('error') || params.get('error_description') || undefined,
    }
  } catch {
    return {}
  }
}

interface FeishuTokenResult {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

async function requestFeishuToken(body: Record<string, string>): Promise<FeishuTokenResult> {
  let res: Response
  try {
    res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('网络请求失败：无法连接飞书授权服务')
  }
  const json: Record<string, any> = await res.json().catch(() => ({}))
  const accessToken: string = json.access_token || json.data?.access_token || ''
  if (!accessToken) {
    const reason = json.error_description || json.msg || json.error || `HTTP ${res.status}`
    throw new Error(`飞书授权失败：${reason}`)
  }
  return {
    accessToken,
    refreshToken: json.refresh_token || json.data?.refresh_token || '',
    expiresIn: Number(json.expires_in || json.data?.expires_in || 7200),
  }
}

function storeFeishuToken(token: FeishuTokenResult): void {
  saveSecret(K.accessToken, token.accessToken)
  if (token.refreshToken) saveSecret(K.refreshToken, token.refreshToken)
  saveSecret(K.expiry, String(Date.now() + token.expiresIn * 1000))
}

export async function exchangeFeishuCode(code: string, verifier: string): Promise<void> {
  const { appId, appSecret } = getFeishuConfig()
  if (!appId || !appSecret) throw new Error('请先配置飞书 App ID 与 App Secret')
  const token = await requestFeishuToken({
    grant_type: 'authorization_code',
    client_id: appId,
    client_secret: appSecret,
    code,
    redirect_uri: FEISHU_REDIRECT_URI,
    code_verifier: verifier,
  })
  storeFeishuToken(token)
  await refreshFeishuUserInfo(token.accessToken).catch(() => {})
}

async function refreshFeishuToken(): Promise<FeishuTokenResult> {
  const { appId, appSecret } = getFeishuConfig()
  const refreshToken = getSecret(K.refreshToken)
  if (!appId || !appSecret || !refreshToken) throw new Error('FEISHU_NEED_LOGIN')
  try {
    const token = await requestFeishuToken({
      grant_type: 'refresh_token',
      client_id: appId,
      client_secret: appSecret,
      refresh_token: refreshToken,
    })
    storeFeishuToken(token)
    return token
  } catch {
    throw new Error('FEISHU_NEED_LOGIN')
  }
}

export async function getValidFeishuToken(): Promise<string> {
  const token = getSecret(K.accessToken)
  const expiry = Number(getSecret(K.expiry) || '0')
  if (token && expiry - 60_000 > Date.now()) return token
  if (token || getSecret(K.refreshToken)) {
    try {
      const refreshed = await refreshFeishuToken()
      return refreshed.accessToken
    } catch {
      throw new Error('FEISHU_NEED_LOGIN')
    }
  }
  throw new Error('FEISHU_NEED_LOGIN')
}

export async function refreshFeishuUserInfo(accessToken: string): Promise<string> {
  const res = await fetch(`${API_BASE}/authen/v1/user_info`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const json: Record<string, any> = await res.json().catch(() => ({}))
  const name: string = json?.data?.name || json?.data?.en_name || ''
  if (name) saveSecret(K.userName, name)
  return name
}

/** 提交手动粘贴的回调地址/授权码（浏览器开发模式或回调服务不可用时） */
export async function submitManualFeishuCallback(input: string, expectedState: string, verifier: string): Promise<void> {
  const parsed = parseOAuthCallback(input)
  if (parsed.error) throw new Error(`飞书授权失败：${parsed.error}`)
  if (!parsed.code) throw new Error('未识别到授权码，请粘贴完整的回调地址或 code')
  if (parsed.state && expectedState && parsed.state !== expectedState) {
    throw new Error('授权校验失败（state 不匹配），请重新登录')
  }
  await exchangeFeishuCode(parsed.code, verifier)
}

/**
 * 交互式登录：
 * - Tauri 桌面端：启动本地 HTTP 回调服务 + 打开系统浏览器 → 自动收取授权码并换取 token
 * - 浏览器开发模式：返回 manual=true，由界面打开授权链接并让用户粘贴回调地址
 */
export async function startFeishuLogin(
  onStatus?: (message: string) => void,
): Promise<{ manual: false } | { manual: true; url: string; state: string; verifier: string }> {
  const req = await createFeishuAuthRequest()
  if (!isTauri()) {
    return { manual: true, url: req.url, state: req.state, verifier: req.verifier }
  }
  onStatus?.('正在打开飞书授权页面…')
  const waitPromise = tauriInvoke<string>('feishu_oauth_wait', {
    port: FEISHU_OAUTH_PORT,
    timeoutSecs: 240,
  })
  // 避免等待回调阻塞打开浏览器
  await openExternal(req.url)
  onStatus?.('请在浏览器中完成飞书授权（完成后会自动返回）…')
  let query: string
  try {
    query = await waitPromise
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : String(e))
  }
  const parsed = parseOAuthCallback(query)
  if (parsed.error) throw new Error(`飞书授权被拒绝：${parsed.error}`)
  if (!parsed.code) throw new Error('未获取到飞书授权码')
  if (parsed.state && parsed.state !== req.state) throw new Error('授权校验失败（state 不匹配），请重试')
  onStatus?.('授权成功，正在获取访问凭证…')
  await exchangeFeishuCode(parsed.code, req.verifier)
  return { manual: false }
}

/* ------------------------------------------------------------------ */
/* OpenAPI 调用                                                         */
/* ------------------------------------------------------------------ */

const AUTH_RETRY_CODES = new Set([99991661, 99991663, 99991664, 99991668, 99991677])

async function feishuApi<T = any>(
  path: string,
  init: { method?: string; json?: unknown; form?: FormData } = {},
  retry = true,
): Promise<T> {
  const token = await getValidFeishuToken()
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
  let body: BodyInit | undefined
  if (init.form) {
    body = init.form
  } else if (init.json !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
    body = JSON.stringify(init.json)
  }
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { method: init.method || 'GET', headers, body })
  } catch {
    throw new Error('网络异常：无法连接飞书开放平台')
  }
  const text = await res.text()
  let json: Record<string, any> = {}
  try { json = text ? JSON.parse(text) : {} } catch { json = {} }
  if (json.code !== undefined && json.code !== 0) {
    if (retry && AUTH_RETRY_CODES.has(Number(json.code))) {
      try { await refreshFeishuToken() } catch { throw new Error('FEISHU_NEED_LOGIN') }
      return feishuApi<T>(path, init, false)
    }
    const msg = json.msg || extractErrorText(text) || `code ${json.code}`
    throw new Error(`飞书接口错误：${msg}`)
  }
  if (!res.ok) throw new Error(`飞书接口异常（HTTP ${res.status}）`)
  return json as T
}

function extractErrorText(text: string): string {
  try {
    const j = JSON.parse(text)
    return j.msg || j.message || ''
  } catch {
    return text.slice(0, 120)
  }
}

async function createFeishuDocument(title: string): Promise<string> {
  const json = await feishuApi('/docx/v1/documents', { method: 'POST', json: { title } })
  const id: string | undefined = json?.data?.document?.document_id
  if (!id) throw new Error('飞书未返回文档 ID')
  return id
}

/** 把 HTML 通过官方 Convert API 转成飞书 blocks；失败返回 null 走本地转换 */
async function convertHtmlViaApi(html: string): Promise<{ firstLevelIds: string[]; blocks: any[] } | null> {
  try {
    const json = await feishuApi('/docx/v1/documents/blocks/convert', {
      method: 'POST',
      json: { content_type: 'html', content: html },
    })
    const data = json?.data
    const firstLevelIds: string[] = data?.first_level_block_ids || []
    const blocks: any[] = data?.blocks || []
    if (!firstLevelIds.length || !blocks.length) return null
    return { firstLevelIds, blocks: stripConvertedBlocks(blocks) }
  } catch (e) {
    if (e instanceof Error && e.message === 'FEISHU_NEED_LOGIN') throw e
    return null
  }
}

/** 去掉 Convert API 返回的只读字段（merge_info 等），避免插入时报错 */
function stripConvertedBlocks(blocks: any[]): any[] {
  const FORBIDDEN = new Set(['merge_info', 'revision_id', 'parent_id', 'comment_ids'])
  const clean = (v: any): any => {
    if (Array.isArray(v)) return v.map(clean)
    if (v && typeof v === 'object') {
      const out: Record<string, any> = {}
      for (const [k, val] of Object.entries(v)) {
        if (FORBIDDEN.has(k)) continue
        out[k] = clean(val)
      }
      return out
    }
    return v
  }
  return blocks.map(clean)
}

/** 通过「创建嵌套块」接口写入由 Convert API 转换出的块（自动分片，每片 ≤ 900 块） */
async function insertConvertedBlocks(
  docId: string,
  firstLevelIds: string[],
  blocks: any[],
  onProgress?: (written: number, total: number) => void,
): Promise<void> {
  const byId = new Map<string, any>()
  for (const b of blocks) if (b.block_id) byId.set(b.block_id, b)

  const collectSubtree = (id: string, acc: Set<string>) => {
    if (acc.has(id)) return
    const b = byId.get(id)
    if (!b) return
    acc.add(id)
    for (const c of b.children || []) collectSubtree(c, acc)
  }

  const chunks: { topIds: string[]; blockIds: Set<string> }[] = []
  let curTop: string[] = []
  let curSet = new Set<string>()
  for (const topId of firstLevelIds) {
    const sub = new Set<string>()
    collectSubtree(topId, sub)
    if (curSet.size + sub.size > 900 && curTop.length > 0) {
      chunks.push({ topIds: curTop, blockIds: curSet })
      curTop = []
      curSet = new Set()
    }
    curTop.push(topId)
    sub.forEach((x) => curSet.add(x))
  }
  if (curTop.length) chunks.push({ topIds: curTop, blockIds: curSet })

  let written = 0
  const total = blocks.length
  for (const chunk of chunks) {
    const descendants = blocks.filter((b) => chunk.blockIds.has(b.block_id))
    const json = await feishuApi(`/docx/v1/documents/${docId}/blocks/${docId}/descendant`, {
      method: 'POST',
      json: { children_id: chunk.topIds, descendants },
    })
    if (json?.code !== undefined && json.code !== 0) {
      throw new Error(`写入飞书文档失败：${json.msg || json.code}`)
    }
    written += descendants.length
    onProgress?.(Math.min(written, total), total)
  }
}

/** 本地转换 blocks 的批量写入（每批 ≤ 50 个顶层子块） */
async function insertBlocksAsChildren(
  docId: string,
  blocks: FeishuBlock[],
  onProgress?: (written: number, total: number) => void,
): Promise<void> {
  const total = blocks.length
  let written = 0
  const plain = blocks.filter((b) => !b.__image)
  for (let i = 0; i < plain.length; i += 50) {
    const chunk = plain.slice(i, i + 50).map(({ __image: _omit, ...rest }) => rest)
    await feishuApi(`/docx/v1/documents/${docId}/blocks/${docId}/children?document_revision_id=-1`, {
      method: 'POST',
      json: { children: chunk },
    })
    written += chunk.length
    onProgress?.(Math.min(written, total), total)
  }
}

async function fetchImageBlob(src: string): Promise<Blob | null> {
  try {
    if (src.startsWith('data:')) {
      const res = await fetch(src)
      return await res.blob()
    }
    const res = await fetch(src, { mode: 'cors' })
    if (!res.ok) return null
    const blob = await res.blob()
    if (blob.size > 20 * 1024 * 1024) return null
    return blob
  } catch {
    return null
  }
}

async function uploadImageToBlock(docId: string, blockId: string, blob: Blob): Promise<void> {
  const ext = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : blob.type.includes('gif') ? 'gif' : 'png'
  const fileName = `editorug_${Date.now()}.${ext}`
  const form = new FormData()
  form.append('file_name', fileName)
  form.append('parent_type', 'docx_image')
  form.append('parent_node', blockId)
  form.append('size', String(blob.size))
  form.append('file', blob, fileName)
  const up = await feishuApi('/drive/v1/medias/upload_all', { method: 'POST', form })
  const fileToken: string | undefined = up?.data?.file_token
  if (!fileToken) throw new Error('飞书图片上传未返回 file_token')
  await feishuApi(`/docx/v1/documents/${docId}/blocks/${blockId}`, {
    method: 'PATCH',
    json: { replace_image: { token: fileToken } },
  })
}

/** 获取文档内所有图片块（按文档顺序） */
async function listImageBlocks(docId: string): Promise<{ block_id: string }[]> {
  const images: { block_id: string }[] = []
  let pageToken = ''
  for (let page = 0; page < 20; page++) {
    const qs = `page_size=500&document_revision_id=-1${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`
    const json = await feishuApi(`/docx/v1/documents/${docId}/blocks?${qs}`)
    const items: any[] = json?.data?.items || []
    for (const b of items) if (b.block_type === 27 && b.block_id) images.push({ block_id: b.block_id })
    if (!json?.data?.has_more || !json?.data?.page_token) break
    pageToken = json.data.page_token
  }
  return images
}

export interface FeishuSendProgress {
  stage: 'convert' | 'create' | 'write' | 'image' | 'done'
  message: string
  current?: number
  total?: number
}

export interface FeishuSendResult {
  documentId: string
  url: string
  title: string
  blockCount: number
  imageCount: number
  imageFailed: number
  mode: 'api-convert' | 'local'
}

export async function sendHtmlToFeishu(
  html: string,
  options: { title?: string; onProgress?: (p: FeishuSendProgress) => void } = {},
): Promise<FeishuSendResult> {
  const { title: fallbackTitle, onProgress } = options
  const cleanHtml = html.trim()
  if (!cleanHtml) throw new Error('没有可发送的排版内容，请先生成预览')

  // 确保登录有效（token 失效会抛 FEISHU_NEED_LOGIN）
  await getValidFeishuToken()

  // 提取标题（优先第一个 h1，其次首个标题）
  const tmp = new DOMParser().parseFromString(cleanHtml, 'text/html')
  const h1Text = tmp.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || ''
  const anyHeading = tmp.querySelector('h1,h2,h3,strong')?.textContent?.replace(/\s+/g, ' ').trim() || ''
  const docTitle = (fallbackTitle || h1Text || anyHeading || 'EditorUG 排版文档').slice(0, 100)

  onProgress?.({ stage: 'create', message: '正在创建飞书文档…' })
  const docId = await createFeishuDocument(docTitle)

  let mode: FeishuSendResult['mode'] = 'api-convert'
  let blockCount = 0
  let imageCount = 0
  let imageFailed = 0
  let converted: { firstLevelIds: string[]; blocks: any[] } | null = null

  onProgress?.({ stage: 'convert', message: '正在转换排版内容…' })
  converted = await convertHtmlViaApi(cleanHtml)

  if (converted) {
    onProgress?.({ stage: 'write', message: '正在写入飞书文档…', current: 0, total: converted.blocks.length })
    await insertConvertedBlocks(docId, converted.firstLevelIds, converted.blocks, (cur, total) => {
      onProgress?.({ stage: 'write', message: '正在写入飞书文档…', current: cur, total })
    })
    blockCount = converted.blocks.length

    // 图片：按 HTML 中 <img> 顺序 与 文档内图片块顺序 一一对应上传
    const imgSrcs = Array.from(tmp.querySelectorAll('img'))
      .map((img) => img.getAttribute('src') || '')
      .filter((s) => !!s)
    if (imgSrcs.length) {
      const imgBlocks = await listImageBlocks(docId)
      const pairCount = Math.min(imgSrcs.length, imgBlocks.length)
      onProgress?.({ stage: 'image', message: '正在上传图片…', current: 0, total: pairCount })
      for (let i = 0; i < pairCount; i++) {
        try {
          const blob = await fetchImageBlob(imgSrcs[i])
          if (!blob) { imageFailed++; continue }
          await uploadImageToBlock(docId, imgBlocks[i].block_id, blob)
          imageCount++
        } catch {
          imageFailed++
        }
        onProgress?.({ stage: 'image', message: '正在上传图片…', current: i + 1, total: pairCount })
      }
      imageFailed += Math.max(0, imgSrcs.length - pairCount)
    }
  } else {
    // 降级：本地 HTML → blocks（需要的基础权限即可，不依赖 convert 权限）
    mode = 'local'
    onProgress?.({ stage: 'convert', message: '使用本地转换写入…' })
    const { title: localTitle, blocks } = htmlToFeishuBlocks(cleanHtml, fallbackTitle)
    void localTitle
    const plainCount = blocks.filter((b) => !b.__image).length
    blockCount = blocks.length
    onProgress?.({ stage: 'write', message: '正在写入飞书文档…', current: 0, total: plainCount })
    await insertBlocksAsChildren(docId, blocks, (cur, total) => {
      onProgress?.({ stage: 'write', message: '正在写入飞书文档…', current: cur, total })
    })

    // 图片：逐张创建图片块 → 上传 → 回填
    const imageBlocks = blocks.filter((b) => b.__image)
    if (imageBlocks.length) {
      onProgress?.({ stage: 'image', message: '正在上传图片…', current: 0, total: imageBlocks.length })
      let idx = 0
      for (const ib of imageBlocks) {
        idx++
        try {
          const blob = await fetchImageBlob(ib.__image!.src)
          if (!blob) throw new Error('download failed')
          const created = await feishuApi(`/docx/v1/documents/${docId}/blocks/${docId}/children?document_revision_id=-1`, {
            method: 'POST',
            json: { children: [{ block_type: 27, image: {} }] },
          })
          const blockId: string | undefined = created?.data?.children?.[0]?.block_id
          if (!blockId) throw new Error('image block create failed')
          await uploadImageToBlock(docId, blockId, blob)
          imageCount++
          blockCount++
        } catch {
          imageFailed++
          // 图片失败时插入一条可点击的图片链接，避免内容缺失
          try {
            await feishuApi(`/docx/v1/documents/${docId}/blocks/${docId}/children?document_revision_id=-1`, {
              method: 'POST',
              json: {
                children: [{
                  block_type: 2,
                  text: {
                    elements: [{
                      text_run: {
                        content: `图片：${ib.__image!.alt || ib.__image!.src.slice(0, 60)}`,
                        text_element_style: { link: { url: ib.__image!.src } },
                      },
                    }],
                  },
                }],
              },
            })
            blockCount++
          } catch { /* ignore */ }
        }
        onProgress?.({ stage: 'image', message: '正在上传图片…', current: idx, total: imageBlocks.length })
      }
    }
  }

  const url = `https://feishu.cn/docx/${docId}`
  onProgress?.({ stage: 'done', message: '已发送到飞书文档' })
  return { documentId: docId, url, title: docTitle, blockCount, imageCount, imageFailed, mode }
}

/** 兼容导出：供调试/测试调用 */
export const __feishuInternals = { feishuApi, convertHtmlViaApi, insertConvertedBlocks, listImageBlocks }
