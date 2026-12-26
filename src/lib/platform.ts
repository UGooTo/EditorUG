/** Tauri 运行时桥接：浏览器开发模式与 Tauri 桌面端均可调用 */

export function isTauri(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { __TAURI__?: unknown }).__TAURI__
}

export async function tauriInvoke<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const t = (window as unknown as { __TAURI__?: { core?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<T> } } }).__TAURI__
  if (!t?.core?.invoke) throw new Error('当前环境不支持本机能力（仅桌面端可用）')
  return t.core.invoke(cmd, args)
}

/** 用系统默认浏览器打开外部链接（浏览器环境下退化为新标签页） */
export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) throw new Error('仅支持打开 http/https 链接')
  if (isTauri()) {
    await tauriInvoke('open_external_url', { url })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
