/**
 * Test UI for dsh-md-handoff.
 *
 * The page loads the plugin's real client half (../client.js) into a stubbed
 * module loader, registers its slots against a stub Context, and renders the
 * two slot components with Preact. Path resolution and prompt sending are
 * replaced with stubs, so nothing here can reach a real Session.
 */
import { render, h } from './vendor/preact.module.js'
import { useCallback, useEffect, useMemo, useState } from './vendor/hooks.module.js'

const FILE_DIR = '/home/you/notes/'
const ACTION_URL = 'demo/present.open?sessionId=demo-session&seq=2&index=0'
const PREFS_KEY = 'dsh-md-handoff.prefs'

/* 首次访问先铺一份示例配置，否则按钮会因为「没有目标源」而不渲染 */
const DEMO_PREFS = {
  extensions: 'md,markdown,html,htm',
  defaultTarget: 'demo-docs',
  targets: [
    { id: 'demo-docs', label: '文档库', skill: 'sync-docs', prompt: '' },
    { id: 'demo-site', label: '站点', skill: 'publish-notes', prompt: '' },
    { id: 'demo-pr', label: 'GitHub', skill: '', prompt: '请把 {path} 这个改动整理成一个 PR 并发出去。' },
  ],
}
const RESET_FLAG = 'dsh-md-handoff.demo-reset'
if (window.localStorage.getItem(PREFS_KEY) === null && window.sessionStorage.getItem(RESET_FLAG) !== '1') {
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(DEMO_PREFS))
}
window.sessionStorage.removeItem(RESET_FLAG)

let demoFile = 'release-notes.md'
let sendMode = 'ok'
let lastPrompt = ''
let lastStatus = ''
const listeners = new Set()

function notify() {
  listeners.forEach(function (listener) {
    listener()
  })
}

window.fetch = function (input) {
  const url = String(input)
  if (url.indexOf('md-handoff/api/file') >= 0) {
    const name = demoFile
    return Promise.resolve({
      ok: true,
      json: function () {
        return Promise.resolve({ ok: true, value: { name: name, path: FILE_DIR + name } })
      },
    })
  }
  return Promise.resolve({ ok: false, json: function () { return Promise.resolve({}) } })
}

const remote = {
  session: {
    prompt(request) {
      const parts = (request && request.content) || []
      lastPrompt = parts.map(function (part) { return part.text || '' }).join('')
      lastStatus = '已发出，等待结果…'
      notify()
      return new Promise(function (resolve, reject) {
        if (sendMode === 'fail') {
          setTimeout(function () {
            lastStatus = '发送失败：remote.session.prompt 被拒绝（示例）'
            notify()
            reject(new Error('示例错误：remote.session.prompt 被拒绝'))
          }, 500)
          return
        }
        setTimeout(function () {
          lastStatus = '发送成功'
          notify()
          resolve({ ok: true })
        }, sendMode === 'slow' ? 2500 : 400)
      })
    },
  },
}

/* ---------------------------------------------------------------- */
/* 用桩 Context 跑一遍插件真实的 apply，拿到它注册的两个槽组件        */
/* ---------------------------------------------------------------- */

let definition = null
window.__ModuleLoader__ = {
  load(value) {
    definition = value
  },
}

await new Promise(function (resolve, reject) {
  const script = document.createElement('script')
  script.src = './client.js'
  script.onload = resolve
  script.onerror = function () {
    reject(new Error('client.js 加载失败'))
  }
  document.head.append(script)
})

if (definition === null) throw new Error('client.js 没有调用 __ModuleLoader__.load')

/**
 * React 的 onChange 语义是「每次输入」，Preact 核心只在 change（失焦）时触发。
 * 这里把 input/textarea 的 onChange 接到 input 事件上，让插件组件的行为与真实 DSH 一致。
 */
function createElement(type, props) {
  const children = Array.prototype.slice.call(arguments, 2)
  if ((type === 'input' || type === 'textarea') && props && typeof props.onChange === 'function' && props.onInput === undefined) {
    const next = Object.assign({}, props)
    next.onInput = props.onChange
    delete next.onChange
    return h.apply(null, [type, next].concat(children))
  }
  return h.apply(null, [type, props].concat(children))
}

const React = {
  createElement: createElement,
  useState: useState,
  useEffect: useEffect,
  useMemo: useMemo,
  useCallback: useCallback,
}

/**
 * 插件用 primitives 里的 Menu 画下拉菜单；测试台没有 primitives，
 * 这里给一个同形状的替代品：锚点 + 打开时的条目列表。
 */
function DemoMenu(props) {
  return h('div', { className: 'demo-menu-anchor' },
    props.anchor,
    props.open
      ? h('div', { className: 'demo-menu', role: 'menu' },
        (props.items || []).map(function (item) {
          return h('button', {
            key: item.id,
            type: 'button',
            role: 'menuitem',
            className: 'demo-menu-item',
            onClick() {
              props.onSelect(item.id)
            },
          }, item.icon || null, h('span', null, item.label))
        }),
      )
      : null,
  )
}

/* 真实 DSH 里 Tooltip 由 primitives 提供；测试台只把它渲染成原生 title */
function DemoTooltip(props) {
  return h('span', { className: 'demo-tooltip', title: props.label }, props.children)
}

const primitives = {
  Menu: DemoMenu,
  Tooltip: DemoTooltip,
  IconChevronDownOutlineRegular(props) {
    return h('svg', {
      width: props && props.size ? props.size : 10,
      height: props && props.size ? props.size : 10,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    }, h('path', { d: 'M4 6.2 8 10.2l4-4' }))
  },
}

const plugin = definition.factory(function (id) {
  if (id === 'react') return React
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return primitives
  throw new Error('demo 没有为 require("' + id + '") 准备替代实现')
})

const slots = {}
plugin.apply({
  effect(callback) {
    callback()
  },
  slots: {
    inject(name, callback) {
      callback()
    },
    register(slotDefinition, component) {
      slots[slotDefinition.name] = { definition: slotDefinition, component: component }
      return function () {}
    },
  },
  remote: remote,
})

const fileActionSlot = slots['deliverables.file.actions']
const settingsSlot = slots['settings.section']

/* ---------------------------------------------------------------- */
/* 测试台界面                                                        */
/* ---------------------------------------------------------------- */

const actionInjected = fileActionSlot.definition.inject('demo-session')

function Field(props) {
  return h('label', { className: 'control' },
    h('span', null, props.label),
    props.children,
  )
}

function App() {
  const [fileName, setFileName] = useState(demoFile)
  const [mode, setMode] = useState(sendMode)
  const [log, setLog] = useState({ prompt: lastPrompt, status: lastStatus })

  useEffect(function () {
    const listener = function () {
      setLog({ prompt: lastPrompt, status: lastStatus })
    }
    listeners.add(listener)
    return function () {
      listeners.delete(listener)
    }
  }, [])

  const fileAction = h(fileActionSlot.component, Object.assign({}, actionInjected, {
    key: fileName,
    actionUrl: ACTION_URL,
    available: true,
  }))

  return h('div', null,
    h('h1', null, 'dsh-md-handoff'),
    h('p', { className: 'lead' }, '交付卡片上的上传按钮 · 交互测试台'),
    h('p', { className: 'note' },
      '页面加载的就是仓库里的 client.js：按钮和下面的设置页都由插件真实代码渲染。文件路径解析与发送被换成了桩，点击不会产生任何真实会话。'),

    h('h2', null, '交付文件卡片'),
    h('p', { className: 'hint' }, '动作区最右边是插件加的按钮；左边两个是宿主内置按钮，仅作对照。配了多个目标源时，按钮右侧会出现箭头。'),
    h('div', { className: 'card' },
      h('div', { className: 'card-icon' }, 'MD'),
      h('div', { className: 'card-body' },
        h('div', { className: 'card-name' }, fileName),
        h('div', { className: 'card-desc' }, '交付文件卡片预览'),
      ),
      h('div', { className: 'card-actions' },
        h('button', { className: 'ghost', type: 'button', disabled: true }, '用 Typora 打开'),
        h('button', { className: 'ghost', type: 'button', disabled: true }, '更多打开方式'),
        fileAction,
      ),
    ),

    h('div', { className: 'controls' },
      h(Field, { label: '卡片文件名' },
        h('input', {
          type: 'text',
          value: fileName,
          onInput(event) {
            demoFile = event.target.value || 'release-notes.md'
            setFileName(demoFile)
          },
        }),
      ),
      h(Field, { label: '发送结果' },
        h('select', {
          value: mode,
          onInput(event) {
            sendMode = event.target.value
            setMode(sendMode)
          },
        },
          h('option', { value: 'ok' }, '成功'),
          h('option', { value: 'slow' }, '成功（慢，可看到「发送中…」）'),
          h('option', { value: 'fail' }, '失败（按钮变「重试」）'),
        ),
      ),
      h('button', {
        className: 'plain-button',
        type: 'button',
        onClick() {
          window.sessionStorage.setItem(RESET_FLAG, '1')
          window.localStorage.removeItem(PREFS_KEY)
          window.location.reload()
        },
      }, '重置配置并刷新'),
    ),

    h('h2', null, '设置页'),
    h('p', { className: 'hint' }, '和桌面端「设置 → 上传到按钮」是同一个组件；改动会立刻反映到上面的按钮。'),
    h('div', { className: 'panel' }, h(settingsSlot.component, null)),

    h('h2', null, '最近一次发送'),
    h('p', { className: 'hint' }, log.status === '' ? '还没点过按钮。点按钮用默认目标源，点箭头可以换一个。' : log.status),
    h('pre', { className: 'log' }, log.prompt === '' ? '（空）' : log.prompt),

    h('footer', null,
      h('div', null, '按钮四种状态：「上传到」 → 发送中… → 已发送（4 秒后复位）；失败时显示「重试」，鼠标悬停可看错误原因。'),
      h('div', null, '下拉菜单里选中某个目标源，会立刻用它发送一次，并把它记成默认。'),
      h('div', null, '首次打开时铺了三个示例目标源（名称即下拉里的条目；两个带虚构 skill，一个只有提示词），所以按钮默认就在；改设置或点「重置配置并刷新」可回到这个状态。'),
      h('div', null, '仓库：',
        h('a', { href: 'https://github.com/16bh/dsh-md-handoff', target: '_blank', rel: 'noreferrer' }, 'github.com/16bh/dsh-md-handoff'),
        ' · 页面用 Preact 渲染，MIT License。'),
    ),
  )
}

render(h(App, null), document.getElementById('app'))
