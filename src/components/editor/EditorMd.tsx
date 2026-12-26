import { useEffect, useId, useRef } from 'react'

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    jQuery: any
    $: any
    editormd: any
  }
}

let loaderPromise: Promise<void> | null = null

function ensureCss(href: string, id: string) {
  if (document.getElementById(id)) return
  const link = document.createElement('link')
  link.id = id
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-ug-src="${src}"]`)
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve()
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => reject(new Error(`脚本加载失败：${src}`)))
      return
    }
    const s = document.createElement('script')
    s.src = src
    s.async = false
    s.dataset.ugSrc = src
    s.onload = () => {
      s.dataset.loaded = '1'
      resolve()
    }
    s.onerror = () => reject(new Error(`脚本加载失败：${src}`))
    document.head.appendChild(s)
  })
}

/** 懒加载 editor.md 运行时（jQuery + editormd + 样式），全局只加载一次 */
function loadEditorMd(): Promise<void> {
  if (window.editormd && window.jQuery) return Promise.resolve()
  if (!loaderPromise) {
    loaderPromise = (async () => {
      ensureCss('/vendor/editormd/css/editormd.min.css', 'ug-editormd-css')
      await loadScript('/vendor/editormd/jquery.min.js')
      await loadScript('/vendor/editormd/editormd.min.js')
    })().catch((err) => {
      loaderPromise = null
      throw err
    })
  }
  return loaderPromise
}

const TOOLBAR_ICONS = [
  'undo', 'redo', '|',
  'bold', 'del', 'italic', 'quote', '|',
  'ug-highlight', 'ug-underline', '|',
  'h1', 'h2', 'h3', '|',
  'list-ul', 'list-ol', 'hr', '|',
  'link', 'image', 'ug-upload-image', 'code', 'table', '|',
  'watch', 'preview', 'fullscreen',
]

const CUSTOM_ICONS: Record<string, string> = {
  'ug-highlight':
    '<a href="javascript:;" title="高亮（==文字==）" unselectable="on"><i class="fa fa-paint-brush" name="ug-highlight"></i></a>',
  'ug-underline':
    '<a href="javascript:;" title="下划线（++文字++）" unselectable="on"><i class="fa fa-underline" name="ug-underline"></i></a>',
  'ug-upload-image':
    '<a href="javascript:;" title="上传图片到图床" unselectable="on"><i class="fa fa-cloud-upload" name="ug-upload-image"></i></a>',
}

export interface EditorMdProps {
  value: string
  onChange: (value: string) => void
  /** 工具栏点击「上传图片」时触发，参数为向编辑器光标处插入 Markdown 的方法 */
  onImageUploadRequest?: (insert: (markdown: string) => void) => void
  placeholder?: string
  className?: string
}

/**
 * Editor.md（https://github.com/pandao/editor.md）React 封装。
 * 保留其原始功能：CodeMirror 编辑、实时预览、工具栏、全屏、搜索等。
 */
export function EditorMd({ value, onChange, onImageUploadRequest, placeholder, className }: EditorMdProps) {
  const rawId = useId()
  const hostId = `editormd-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<any>(null)
  const valueRef = useRef(value)
  const onChangeRef = useRef(onChange)
  const uploadRef = useRef(onImageUploadRequest)
  const applyingExternalRef = useRef(false)

  valueRef.current = value
  onChangeRef.current = onChange
  uploadRef.current = onImageUploadRequest

  // 初始化 editor.md
  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container) return

    loadEditorMd()
      .then(() => {
        if (cancelled || !containerRef.current || editorRef.current) return
        const host = document.createElement('div')
        host.id = hostId
        host.className = 'ug-editormd-host'
        containerRef.current.appendChild(host)

        const editor = window.editormd(hostId, {
          width: '100%',
          height: '100%',
          path: '/vendor/editormd/lib/',
          markdown: valueRef.current || '',
          mode: 'gfm',
          theme: 'default',
          previewTheme: 'default',
          editorTheme: 'default',
          watch: false,
          lineNumbers: false,
          lineWrapping: true,
          autoFocus: false,
          tabSize: 2,
          indentUnit: 2,
          placeholder: placeholder || '在这里输入或粘贴 Markdown 文章…',
          syncScrolling: true,
          codeFold: true,
          searchReplace: true,
          taskList: true,
          emoji: false,
          tex: false,
          flowChart: false,
          sequenceDiagram: false,
          htmlDecode: false,
          previewCodeHighlight: true,
          toolbarIcons: TOOLBAR_ICONS,
          toolbarCustomIcons: CUSTOM_ICONS,

          onload: function (this: any) {
            const ed = this
            if (ed.__ugBound || !ed.cm) return
            ed.__ugBound = true
            ed.cm.on('change', () => {
              if (applyingExternalRef.current) return
              const md = ed.getMarkdown() as string
              if (md !== valueRef.current) onChangeRef.current(md)
            })
          },
          toolbarHandlers: {
            'ug-highlight': function (this: any, cm: any) {
              const selection = cm.getSelection() || '高亮文字'
              this.replaceSelection(`==${selection}==`)
            },
            'ug-underline': function (this: any, cm: any) {
              const selection = cm.getSelection() || '下划线文字'
              this.replaceSelection(`++${selection}++`)
            },
            'ug-upload-image': function (this: any) {
              const editorInstance = this
              uploadRef.current?.((md: string) => {
                editorInstance.replaceSelection(md)
              })
            },
          },
        })

        editorRef.current = editor
      })
      .catch((err) => {
        console.error('[EditorMd] 初始化失败', err)
        if (containerRef.current) {
          containerRef.current.innerHTML =
            '<div style="padding:16px;font-size:12px;color:#e71438;">Markdown 编辑器加载失败，请刷新重试</div>'
        }
      })

    return () => {
      cancelled = true
      editorRef.current = null
      if (containerRef.current) containerRef.current.innerHTML = ''
    }
    // 只在挂载时初始化一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 外部（AI 生成 / 富文本转换 / 清空）更新内容时同步进编辑器
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const current = editor.getMarkdown()
    if (value === current) return
    applyingExternalRef.current = true
    try {
      editor.setMarkdown(value)
    } finally {
      applyingExternalRef.current = false
    }
  }, [value])

  return <div ref={containerRef} className={`ug-editormd-wrap h-full w-full ${className || ''}`} />
}
