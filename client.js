/**
 * Client half of the dsh-md-handoff plugin.
 *
 * Adds one configurable button to every Markdown delivery card: clicking it
 * hands the presented file path to the skill you configured, by sending a normal
 * prompt into the owning Session.
 */
window.__ModuleLoader__.load({
  id: 'dsh-md-handoff',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useState } = React
    const h = React.createElement

    const ENDPOINT = 'md-handoff/api/file'
    const PREFS_KEY = 'dsh-md-handoff.prefs'
    const STYLE_ID = 'dsh-md-handoff-style'
    const STATUS_MS = 4000
    const CACHE_LIMIT = 200

    const DEFAULT_PREFS = {
      label: '',
      skill: '',
      extensions: 'md,markdown',
      template: '请使用 {skill} 技能处理这个文件：{path}',
    }

    const CSS = [
      '.dsh-mdh-action{display:inline-flex;align-items:center;gap:4px;height:24px;max-width:200px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease}',
      '.dsh-mdh-action:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}',
      '.dsh-mdh-action:disabled{cursor:default;opacity:.7}',
      '.dsh-mdh-action[data-phase=sent]{color:var(--dsw-alias-label-tertiary)}',
      '.dsh-mdh-action[data-phase=error]{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-mdh-icon{flex:0 0 auto;display:inline-flex;color:inherit}',
      '.dsh-mdh-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsh-mdh-settings{display:flex;flex-direction:column;gap:14px;max-width:560px;padding:4px 0 8px}',
      '.dsh-mdh-settings-title{margin:0;font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsh-mdh-settings-intro{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.dsh-mdh-field{display:flex;flex-direction:column;gap:6px}',
      '.dsh-mdh-field-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsh-mdh-input{width:100%;box-sizing:border-box;min-height:30px;padding:5px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1.5}',
      '.dsh-mdh-input:focus{outline:none;border-color:var(--dsw-alias-border-l2)}',
      '.dsh-mdh-textarea{min-height:60px;resize:vertical;font-family:inherit}',
      '.dsh-mdh-field-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-mdh-notice{padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}',
      '.dsh-mdh-preview{margin:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1.6;white-space:pre-wrap;word-break:break-all}',
    ].join('')

    /* ---------------------------------------------------------------- */
    /* 配置：localStorage，四个字段，随输入即时保存                        */
    /* ---------------------------------------------------------------- */

    const prefListeners = new Set()
    let prefsCache = null

    function readPrefs() {
      if (prefsCache !== null) return prefsCache
      let stored = null
      try {
        stored = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null')
      } catch (error) {
        stored = null
      }
      const next = Object.assign({}, DEFAULT_PREFS)
      if (stored !== null && typeof stored === 'object') {
        Object.keys(DEFAULT_PREFS).forEach(function (key) {
          if (typeof stored[key] === 'string') next[key] = stored[key]
        })
      }
      prefsCache = next
      return next
    }

    function writePrefs(patch) {
      prefsCache = Object.assign({}, readPrefs(), patch)
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefsCache))
      } catch (error) {
        /* 隐私模式写不进去就只在本次会话生效 */
      }
      prefListeners.forEach(function (listener) {
        try {
          listener()
        } catch (error) {
          /* 单个订阅者出错不影响别人 */
        }
      })
    }

    function subscribePrefs(listener) {
      prefListeners.add(listener)
      return function () {
        prefListeners.delete(listener)
      }
    }

    function usePrefs() {
      const [snapshot, setSnapshot] = useState(readPrefs)
      useEffect(function () {
        return subscribePrefs(function () {
          setSnapshot(readPrefs())
        })
      }, [])
      return snapshot
    }

    function parseExtensions(raw) {
      const list = String(raw || '').split(/[,;\s]+/).map(function (item) {
        return item.replace(/^\./, '').toLowerCase()
      }).filter(Boolean)
      return list.length > 0 ? list : ['md', 'markdown']
    }

    function matchesExtension(name, extensions) {
      const dot = name.lastIndexOf('.')
      if (dot < 0 || dot === name.length - 1) return false
      return extensions.indexOf(name.slice(dot + 1).toLowerCase()) >= 0
    }

    function renderPrompt(template, values) {
      const source = typeof template === 'string' && template !== '' ? template : DEFAULT_PREFS.template
      return source
        .replace(/{skill}/g, values.skill)
        .replace(/{path}/g, values.path)
        .replace(/{name}/g, values.name)
    }

    function newRequestId() {
      const crypto = window.crypto
      if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
      return 'md-handoff-' + Date.now() + '-' + Math.random().toString(16).slice(2)
    }

    function localTimeZone() {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone
      } catch (error) {
        return undefined
      }
    }

    /* ---------------------------------------------------------------- */
    /* 文件路径：卡片只给 actionUrl，坐标换路径走插件自己的 host 路由      */
    /* ---------------------------------------------------------------- */

    const resolved = new Map()
    const resolving = new Map()

    function coordinates(actionUrl) {
      try {
        const url = new URL(actionUrl, document.baseURI)
        return {
          sessionId: url.searchParams.get('sessionId') || '',
          seq: url.searchParams.get('seq') || '',
          index: url.searchParams.get('index') || '',
        }
      } catch (error) {
        return null
      }
    }

    function lookupPath(actionUrl) {
      if (resolved.has(actionUrl)) return Promise.resolve(resolved.get(actionUrl))
      const pending = resolving.get(actionUrl)
      if (pending) return pending

      const coords = coordinates(actionUrl)
      if (coords === null || coords.sessionId === '' || coords.seq === '' || coords.index === '') {
        return Promise.resolve(null)
      }
      let url
      try {
        url = new URL(ENDPOINT, document.baseURI)
      } catch (error) {
        return Promise.resolve(null)
      }
      url.searchParams.set('sessionId', coords.sessionId)
      url.searchParams.set('seq', coords.seq)
      url.searchParams.set('index', coords.index)

      const request = fetch(url.href, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      })
        .then(function (response) {
          return response.ok ? response.json() : null
        })
        .then(function (body) {
          if (!body || body.ok !== true || !body.value || typeof body.value.path !== 'string') return null
          return { name: String(body.value.name || ''), path: body.value.path }
        })
        .catch(function () {
          return null
        })
        .then(function (value) {
          resolving.delete(actionUrl)
          if (resolved.size >= CACHE_LIMIT) resolved.delete(resolved.keys().next().value)
          resolved.set(actionUrl, value)
          return value
        })

      resolving.set(actionUrl, request)
      return request
    }

    /* ---------------------------------------------------------------- */
    /* 卡片上的按钮                                                       */
    /* ---------------------------------------------------------------- */

    function UploadIcon() {
      return h('svg', {
        className: 'dsh-mdh-icon',
        width: 12,
        height: 12,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('path', { d: 'M8 10.5V2.6' }),
        h('path', { d: 'M5.2 5.4 8 2.6l2.8 2.8' }),
        h('path', { d: 'M2.8 10.2v2.4a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-2.4' }),
      )
    }

    function HandoffAction(props) {
      const prefs = usePrefs()
      const actionUrl = props.actionUrl
      const available = props.available !== false
      const [file, setFile] = useState(null)
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState('')

      useEffect(function () {
        if (!available || typeof actionUrl !== 'string' || actionUrl === '') return undefined
        let live = true
        lookupPath(actionUrl).then(function (value) {
          if (live) setFile(value)
        })
        return function () {
          live = false
        }
      }, [actionUrl, available])

      useEffect(function () {
        if (phase !== 'sent' && phase !== 'error') return undefined
        const timer = setTimeout(function () {
          setPhase('idle')
          setError('')
        }, STATUS_MS)
        return function () {
          clearTimeout(timer)
        }
      }, [phase])

      const extensions = useMemo(function () {
        return parseExtensions(prefs.extensions)
      }, [prefs.extensions])

      const onClick = useCallback(function () {
        if (phase === 'sending' || file === null) return
        const text = renderPrompt(prefs.template, {
          skill: prefs.skill,
          path: file.path,
          name: file.name,
        })
        setPhase('sending')
        setError('')
        props.handoff.send(props.sessionId, text).then(function () {
          setPhase('sent')
        }).catch(function (cause) {
          setPhase('error')
          setError(String(cause && cause.message ? cause.message : cause))
        })
      }, [phase, file, prefs.template, prefs.skill, props.handoff, props.sessionId])

      if (!available) return null
      /* 没配 skill 就没有可执行的动作，别在卡片上留一个点了没反应的按钮 */
      if (prefs.skill === '') return null
      if (file === null || !matchesExtension(file.name, extensions)) return null

      const label = phase === 'sending'
        ? '发送中…'
        : phase === 'sent'
          ? '已发送'
          : phase === 'error'
            ? '重试'
            : (prefs.label || prefs.skill)
      const title = phase === 'error'
        ? error
        : '调用 ' + prefs.skill + ' 处理 ' + file.name

      return h('button', {
        type: 'button',
        key: actionUrl,
        className: 'dsh-mdh-action',
        'data-phase': phase,
        title: title,
        disabled: phase === 'sending',
        onClick: onClick,
      },
        h(UploadIcon, null),
        h('span', { className: 'dsh-mdh-label' }, label),
      )
    }

    /* ---------------------------------------------------------------- */
    /* 设置页                                                             */
    /* ---------------------------------------------------------------- */

    function SettingsSection() {
      const prefs = usePrefs()

      const configured = prefs.skill !== ''
      const rows = [
        { key: 'skill', title: '调用的 skill', hint: '点击后把文件交给哪个 skill，写 skill 名称（会话技能目录里的名字）', placeholder: '例如 your-skill-name' },
        { key: 'label', title: '按钮文案', hint: '交付卡片上显示的按钮文字；留空则直接显示 skill 名称', placeholder: prefs.skill || '留空则显示 skill 名称' },
        { key: 'extensions', title: '生效的扩展名', hint: '逗号分隔；不在列表里的文件卡片不会出现按钮', placeholder: DEFAULT_PREFS.extensions },
        { key: 'template', title: '提示词模板', hint: '支持占位符 {skill}、{path}、{name}', placeholder: DEFAULT_PREFS.template, multiline: true },
      ]

      function change(key, value) {
        const patch = {}
        patch[key] = value
        writePrefs(patch)
      }

      return h('div', { className: 'dsh-mdh-settings' },
        h('h3', { className: 'dsh-mdh-settings-title' }, 'MD 托管按钮'),
        h('p', { className: 'dsh-mdh-settings-intro' },
          '对话里每个 Markdown 交付卡片会多出一个按钮；点击后把该文件的路径按上面的模板发给指定 skill，走正常的一轮对话。'),
        configured
          ? null
          : h('p', { className: 'dsh-mdh-field-hint dsh-mdh-notice' },
            '还没填 skill：填上之后，卡片上才会出现按钮。'),
        rows.map(function (row) {
          const control = row.multiline
            ? h('textarea', {
              className: 'dsh-mdh-input dsh-mdh-textarea',
              rows: 3,
              value: prefs[row.key],
              placeholder: row.placeholder,
              onChange: function (event) { change(row.key, event.target.value) },
            })
            : h('input', {
              className: 'dsh-mdh-input',
              type: 'text',
              value: prefs[row.key],
              placeholder: row.placeholder,
              onChange: function (event) { change(row.key, event.target.value) },
            })
          return h('label', { className: 'dsh-mdh-field', key: row.key },
            h('span', { className: 'dsh-mdh-field-title' }, row.title),
            control,
            h('span', { className: 'dsh-mdh-field-hint' }, row.hint),
          )
        }),
        h('p', { className: 'dsh-mdh-field-hint' }, '配置保存在本机浏览器存储里，刷新页面后仍然保留。'),
        h('pre', { className: 'dsh-mdh-preview' }, renderPrompt(prefs.template, {
          skill: prefs.skill || '<skill>',
          path: '/path/to/report.md',
          name: 'report.md',
        })),
      )
    }

    /* ---------------------------------------------------------------- */
    /* 样式注入与注册                                                     */
    /* ---------------------------------------------------------------- */

    function injectStyle() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID)) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.append(style)
    }

    return {
      name: 'dsh-md-handoff',
      inject: ['slots', 'remote', 'remote.session'],
      apply(ctx) {
        injectStyle()

        const handoff = {
          send(sessionId, text) {
            const request = {
              requestId: newRequestId(),
              sessionId: sessionId,
              mode: 'queue',
              content: [{ type: 'text', text: text }],
            }
            const zone = localTimeZone()
            if (zone) request.clientTimeZone = zone
            return ctx.remote.session.prompt(request)
          },
        }

        ctx.effect(function () {
          return ctx.slots.inject('deliverables.file.actions', function () {
            return ctx.slots.register({
              name: 'deliverables.file.actions',
              id: 'md-handoff',
              order: 30,
              inject: function (sessionId) {
                return { sessionId: sessionId, handoff: handoff }
              },
            }, HandoffAction)
          })
        })

        ctx.effect(function () {
          return ctx.slots.inject('settings.section', function () {
            return ctx.slots.register({
              name: 'settings.section',
              id: 'md-handoff',
              order: 61,
              label: function () {
                return 'MD 托管按钮'
              },
            }, SettingsSection)
          })
        })
      },
    }
  },
})
