/**
 * Client half of the dsh-md-handoff plugin.
 *
 * Adds one "upload to" button to every Markdown delivery card: clicking it
 * hands the presented file path to a target you configured (a skill, a plain
 * prompt, or both), by sending a normal prompt into the owning Session.
 *
 * Several targets share one split button, the same way the built-in "open"
 * control shares its menu between applications.
 */
window.__ModuleLoader__.load({
  id: 'dsh-md-handoff',
  factory(require) {
    const React = require('react')
    const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    const Menu = primitives.Menu
    const IconChevronDownOutlineRegular = primitives.IconChevronDownOutlineRegular
    /* 老一点的宿主可能没有 Tooltip；缺了就直出 children，不影响按钮本身 */
    const PrimitiveTooltip = primitives.Tooltip
    function Tooltip(props) {
      return PrimitiveTooltip === undefined ? props.children : h(PrimitiveTooltip, props)
    }
    const { useCallback, useEffect, useMemo, useState } = React
    const h = React.createElement

    const ENDPOINT = 'md-handoff/api/file'
    const PREFS_KEY = 'dsh-md-handoff.prefs'
    const STYLE_ID = 'dsh-md-handoff-style'
    const STATUS_MS = 4000
    const CACHE_LIMIT = 200

    /* 按钮文案固定成动词，目标源名字只出现在下拉菜单里，和内置的「打开」一致 */
    const BUTTON_LABEL = '上传到'
    const SKILL_PROMPT = '请使用 {skill} 技能把这个文件：{path} 上传到 {label}'
    const SKILL_PROMPT_BARE = '请使用 {skill} 技能处理这个文件：{path}'
    const PLAIN_PROMPT = '请把这个文件：{path} 上传到 {label}'
    const PLAIN_PROMPT_BARE = '请处理这个文件：{path}'

    const DEFAULT_EXTENSIONS = 'md,markdown,html,htm'

    const DEFAULT_PREFS = {
      extensions: DEFAULT_EXTENSIONS,
      targets: [],
      defaultTarget: '',
    }

    /* 尺寸与交互态对齐宿主原生的分裂按钮（open-in-app 的 OpenTargetButton） */
    const CSS = [
      '.dsh-mdh-split{box-sizing:border-box;display:inline-flex;align-items:stretch;height:24px;overflow:hidden;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-sm);font-family:var(--dsw-font-family)}',
      '.dsh-mdh-main,.dsh-mdh-chevron{display:inline-flex;align-items:center;justify-content:center;border:0;background:0 0;color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;line-height:16px;white-space:nowrap;cursor:pointer}',
      '.dsh-mdh-main{gap:4px;padding:3px 5px;min-width:0}',
      '.dsh-mdh-chevron{padding:3px 4px 3px 3px;border-left:.5px solid var(--dsw-alias-border-l4);color:var(--dsw-alias-label-secondary)}',
      '.dsh-mdh-main:focus-visible,.dsh-mdh-chevron:focus-visible{background:var(--dsw-alias-interactive-bg-hover)}',
      '@media (hover:hover){.dsh-mdh-main:hover:not(:disabled),.dsh-mdh-chevron:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}',
      '.dsh-mdh-main:disabled,.dsh-mdh-chevron:disabled{cursor:default}',
      '.dsh-mdh-split[data-phase=sent] .dsh-mdh-main{color:var(--dsw-alias-label-tertiary)}',
      '.dsh-mdh-split[data-phase=error] .dsh-mdh-main{color:var(--dsw-alias-state-error-primary)}',
      '.dsh-mdh-icon{flex:0 0 auto;display:inline-flex;color:inherit}',
      '.dsh-mdh-label{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsh-mdh-menu-anchor{display:inline-flex;flex:none;align-self:center;max-width:100%}',
      '.dsh-mdh-settings{display:flex;flex-direction:column;gap:14px;max-width:620px;padding:4px 0 8px}',
      '.dsh-mdh-settings-title{margin:0;font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsh-mdh-settings-intro{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.dsh-mdh-field{display:flex;flex-direction:column;gap:6px}',
      '.dsh-mdh-field-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dsh-mdh-input{width:100%;box-sizing:border-box;min-height:30px;padding:5px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1.5}',
      '.dsh-mdh-input:focus{outline:none}',
      '.dsh-mdh-input:focus-visible{border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-mdh-textarea{min-height:54px;resize:vertical;font-family:inherit}',
      '.dsh-mdh-field-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}',
      '.dsh-mdh-notice{padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}',
      '.dsh-mdh-preview{margin:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:1.6;white-space:pre-wrap;word-break:break-all}',
      '.dsh-mdh-targets{display:flex;flex-direction:column;gap:10px}',
      '.dsh-mdh-target{padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-mdh-target-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
      '.dsh-mdh-target-head .dsh-mdh-input{min-height:26px;padding:2px 7px;font-size:12px;font-weight:600}',
      '.dsh-mdh-target-body{display:flex;flex-direction:column;gap:8px}',
      '.dsh-mdh-target-foot{display:flex;align-items:center;gap:6px;margin-top:8px}',
      '.dsh-mdh-tag{flex:0 0 auto;white-space:nowrap;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:4px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px}',
      '.dsh-mdh-link{flex:0 0 auto;white-space:nowrap;border:0;background:none;padding:0 2px;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer}',
      '@media (hover:hover){.dsh-mdh-link:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}.dsh-mdh-link[data-danger]:hover{color:var(--dsw-alias-state-error-primary)}}',
      '.dsh-mdh-link:focus-visible{outline:none;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsh-mdh-spacer{flex:1 1 auto}',
    ].join('')

    /* ---------------------------------------------------------------- */
    /* 配置：localStorage；一组目标源，每个目标源一条提示词                */
    /* ---------------------------------------------------------------- */

    const prefListeners = new Set()
    let prefsCache = null

    function nextTargetId() {
      return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    }

    function normalizeTargets(value) {
      if (!Array.isArray(value)) return []
      const list = []
      value.forEach(function (item) {
        if (item === null || typeof item !== 'object') return
        const skill = typeof item.skill === 'string' ? item.skill.trim() : ''
        const label = typeof item.label === 'string' ? item.label.trim() : ''
        const prompt = typeof item.prompt === 'string' ? item.prompt : ''
        if (skill === '' && label === '' && prompt.trim() === '') return
        list.push({
          id: typeof item.id === 'string' && item.id !== '' ? item.id : nextTargetId(),
          label: label || skill,
          skill: skill,
          prompt: prompt,
        })
      })
      return list
    }

    function readPrefs() {
      if (prefsCache !== null) return prefsCache
      let stored = null
      try {
        stored = JSON.parse(window.localStorage.getItem(PREFS_KEY) || 'null')
      } catch (error) {
        stored = null
      }
      const record = stored !== null && typeof stored === 'object' ? stored : {}
      let targets = normalizeTargets(record.targets)
      /* 旧版本只有一个 skill + 全局模板，读到时折叠成一个目标源 */
      if (targets.length === 0) {
        const legacySkill = typeof record.skill === 'string' ? record.skill.trim() : ''
        const legacyLabel = typeof record.label === 'string' ? record.label.trim() : ''
        if (legacySkill !== '' || legacyLabel !== '') {
          targets = [{
            id: nextTargetId(),
            label: legacyLabel || legacySkill,
            skill: legacySkill,
            prompt: typeof record.template === 'string' ? record.template : '',
          }]
        }
      }
      const wanted = typeof record.defaultTarget === 'string' ? record.defaultTarget : ''
      const next = {
        extensions: typeof record.extensions === 'string' && record.extensions.trim() !== ''
          ? record.extensions
          : DEFAULT_PREFS.extensions,
        targets: targets,
        defaultTarget: targets.some(function (item) { return item.id === wanted })
          ? wanted
          : (targets.length > 0 ? targets[0].id : ''),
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
      const list = String(raw || '')
        .split(/[\s,;]+/)
        .map(function (item) {
          return item.replace(/^\./, '').toLowerCase()
        })
        .filter(Boolean)
      return list.length > 0 ? list : DEFAULT_EXTENSIONS.split(',')
    }

    function matchesExtension(name, extensions) {
      const dot = name.lastIndexOf('.')
      if (dot < 0 || dot === name.length - 1) return false
      return extensions.indexOf(name.slice(dot + 1).toLowerCase()) >= 0
    }

    /* 目标源可以只写提示词，不配 skill；{skill} 落空时把多出来的空格收掉 */
    function renderPrompt(target, values) {
      const label = target.label !== '' ? target.label : target.skill
      const custom = target.prompt.trim()
      /* 提示词里写了 {skill} 却没配 skill 时，退回默认句式，避免出现「请使用  技能」这种空洞 */
      const usable = custom !== '' && (target.skill !== '' || custom.indexOf('{skill}') < 0)
      let template = custom
      if (!usable) {
        if (target.skill !== '') template = label !== '' ? SKILL_PROMPT : SKILL_PROMPT_BARE
        else template = label !== '' ? PLAIN_PROMPT : PLAIN_PROMPT_BARE
      }
      return template
        .replace(/{skill}/g, target.skill)
        .replace(/{label}/g, label)
        .replace(/{path}/g, values.path)
        .replace(/{name}/g, values.name)
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+([，。；：、）])/g, '$1')
        .trim()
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
    /* 卡片上的按钮：主体 = 默认目标源，箭头 = 全部目标源                  */
    /* ---------------------------------------------------------------- */

    function UploadIcon() {
      return h('svg', {
        className: 'dsh-mdh-icon',
        width: 13,
        height: 13,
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
      const [menuOpen, setMenuOpen] = useState(false)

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

      const targets = prefs.targets
      const primary = useMemo(function () {
        const found = targets.filter(function (item) { return item.id === prefs.defaultTarget })[0]
        return found || targets[0] || null
      }, [targets, prefs.defaultTarget])

      const run = useCallback(function (target) {
        if (target === null || file === null || phase === 'sending') return
        setMenuOpen(false)
        setPhase('sending')
        setError('')
        const text = renderPrompt(target, { path: file.path, name: file.name })
        props.handoff.send(props.sessionId, text).then(function () {
          setPhase('sent')
        }).catch(function (cause) {
          setPhase('error')
          setError(String(cause && cause.message ? cause.message : cause))
        })
      }, [file, phase, props.handoff, props.sessionId])

      const choose = useCallback(function (id) {
        const target = targets.filter(function (item) { return item.id === id })[0]
        if (target === undefined) return
        writePrefs({ defaultTarget: target.id })
        run(target)
      }, [targets, run])

      if (!available) return null
      if (targets.length === 0) return null
      if (file === null || !matchesExtension(file.name, extensions)) return null
      if (primary === null) return null

      const busy = phase === 'sending'
      const label = phase === 'sending'
        ? '发送中…'
        : phase === 'sent'
          ? '已发送'
          : phase === 'error'
            ? '重试'
            : BUTTON_LABEL
      const targetName = primary.label !== '' ? primary.label : primary.skill
      const title = phase === 'error'
        ? error
        : '把 ' + file.name + ' 上传到「' + targetName + '」'
      const actionLabel = phase === 'sending'
        ? '正在上传到「' + targetName + '」'
        : phase === 'sent'
          ? '已上传到「' + targetName + '」'
          : phase === 'error'
            ? '上传失败，重试上传到「' + targetName + '」。' + error
            : title
      const menuVisible = menuOpen && !busy

      const split = h('div', { className: 'dsh-mdh-split', 'data-phase': phase },
        h(Tooltip, { portal: true, label: title, side: 'bottom', delayMs: 500 },
          h('button', {
            type: 'button',
            className: 'dsh-mdh-main',
            disabled: busy,
            'aria-label': actionLabel,
            'aria-live': 'polite',
            onClick: function () { run(primary) },
          },
            h(UploadIcon, null),
            h('span', { className: 'dsh-mdh-label' }, label),
          ),
        ),
        targets.length > 1
          ? h(Tooltip, { portal: true, label: '选择上传目标', side: 'bottom', delayMs: 500 },
            h('button', {
              type: 'button',
              className: 'dsh-mdh-chevron',
              'aria-haspopup': 'menu',
              'aria-expanded': menuVisible,
              'aria-label': '选择上传目标',
              disabled: busy,
              onClick: function () { setMenuOpen(function (value) { return !value }) },
            }, h(IconChevronDownOutlineRegular, { size: 10 })),
          )
          : null,
      )

      if (targets.length === 1) return h('div', { key: actionUrl }, split)

      return h(Menu, {
        key: actionUrl,
        className: 'dsh-mdh-menu-anchor',
        open: menuVisible,
        autoFocus: true,
        portal: true,
        dense: true,
        align: 'end',
        onClose: function () { setMenuOpen(false) },
        items: targets.map(function (item) {
          const name = item.label !== '' ? item.label : (item.skill !== '' ? item.skill : '未命名目标')
          return {
            id: item.id,
            label: name,
          }
        }),
        onSelect: choose,
        anchor: split,
      })
    }

    /* ---------------------------------------------------------------- */
    /* 设置页                                                             */
    /* ---------------------------------------------------------------- */

    function TargetEditor(props) {
      const target = props.target
      const primary = props.primary

      function change(patch) {
        props.onChange(Object.assign({}, target, patch))
      }

      return h('div', { className: 'dsh-mdh-target' },
        h('div', { className: 'dsh-mdh-target-head' },
          h('input', {
            className: 'dsh-mdh-input',
            type: 'text',
            value: target.label,
            placeholder: '目标源名称，例如「文档库」',
            onChange: function (event) { change({ label: event.target.value }) },
          }),
          primary
            ? h('span', { className: 'dsh-mdh-tag' }, '默认')
            : h('button', {
              type: 'button',
              className: 'dsh-mdh-link',
              onClick: function () { props.onMakeDefault() },
            }, '设为默认'),
          h('span', { className: 'dsh-mdh-spacer' }),
          h('button', {
            type: 'button',
            className: 'dsh-mdh-link',
            'data-danger': '',
            onClick: function () { props.onRemove() },
          }, '删除'),
        ),
        h('div', { className: 'dsh-mdh-target-body' },
          h('input', {
            className: 'dsh-mdh-input',
            type: 'text',
            value: target.skill,
            placeholder: '可选：skill 名称，例如 publish-notes',
            onChange: function (event) { change({ skill: event.target.value }) },
          }),
          h('textarea', {
            className: 'dsh-mdh-input dsh-mdh-textarea',
            rows: 2,
            value: target.prompt,
            placeholder: target.skill !== '' ? SKILL_PROMPT : PLAIN_PROMPT,
            onChange: function (event) { change({ prompt: event.target.value }) },
          }),
          h('span', { className: 'dsh-mdh-field-hint' },
            '提示词支持 {skill}、{label}、{path}、{name}；不填就按上面的默认句式，会自动带上目标源名称。'),
        ),
      )
    }

    function SettingsSection() {
      const prefs = usePrefs()
      const targets = prefs.targets

      function patchTargets(next) {
        const wanted = next.some(function (item) { return item.id === prefs.defaultTarget })
          ? prefs.defaultTarget
          : (next.length > 0 ? next[0].id : '')
        writePrefs({ targets: next, defaultTarget: wanted })
      }

      function addTarget() {
        patchTargets(targets.concat([{
          id: nextTargetId(),
          label: '',
          skill: '',
          prompt: '',
        }]))
      }

      const primary = targets.filter(function (item) { return item.id === prefs.defaultTarget })[0] || targets[0] || null

      return h('div', { className: 'dsh-mdh-settings' },
        h('h3', { className: 'dsh-mdh-settings-title' }, '上传到按钮'),
        h('p', { className: 'dsh-mdh-settings-intro' },
          '对话里每个符合扩展名的交付卡片都会多出一个「上传到」按钮；点它就把文件路径按这条目标的提示词发给当前会话，走正常的一轮对话。配多个目标时，按钮右侧会出现箭头，下拉里按名称切换。'),
        targets.length === 0
          ? h('p', { className: 'dsh-mdh-field-hint dsh-mdh-notice' },
            '还没有目标源：加一个之后，卡片上才会出现按钮。')
          : null,
        h('div', { className: 'dsh-mdh-targets' },
          targets.map(function (target) {
            return h(TargetEditor, {
              key: target.id,
              target: target,
              primary: primary !== null && target.id === primary.id,
              onChange: function (next) {
                patchTargets(targets.map(function (item) { return item.id === next.id ? next : item }))
              },
              onMakeDefault: function () {
                writePrefs({ defaultTarget: target.id })
              },
              onRemove: function () {
                patchTargets(targets.filter(function (item) { return item.id !== target.id }))
              },
            })
          }),
        ),
        h('div', null,
          h('button', {
            type: 'button',
            className: 'dsh-mdh-link',
            onClick: addTarget,
          }, '+ 添加目标源'),
        ),
        h('label', { className: 'dsh-mdh-field' },
          h('span', { className: 'dsh-mdh-field-title' }, '生效的扩展名'),
          h('input', {
            className: 'dsh-mdh-input',
            type: 'text',
            value: prefs.extensions,
            placeholder: DEFAULT_PREFS.extensions,
            onChange: function (event) { writePrefs({ extensions: event.target.value }) },
          }),
          h('span', { className: 'dsh-mdh-field-hint' }, '逗号分隔；不在列表里的文件卡片不会出现按钮。'),
        ),
        h('p', { className: 'dsh-mdh-field-hint' },
          '配置保存在本机浏览器存储里，刷新页面后仍然保留。'),
        primary === null
          ? null
          : h('pre', { className: 'dsh-mdh-preview' }, renderPrompt(primary, {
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
                return '上传到按钮'
              },
            }, SettingsSection)
          })
        })
      },
    }
  },
})
