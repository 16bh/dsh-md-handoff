/**
 * Host half of the dsh-md-handoff plugin.
 *
 * The delivery card's action slot only receives an authenticated
 * `present.open` route carrying Session event coordinates, never the file
 * path. This route turns those coordinates back into the path of the presented
 * file so the client half can decide whether the card is a Markdown artifact
 * and hand that path to a skill.
 */
import { basename, isAbsolute, join } from 'node:path'

export const name = 'dsh-md-handoff'
export const inject = ['webServer', 'connection']

const ROUTE_PATH = '/md-handoff/api/file'
const MAX_CACHE_ENTRIES = 512

export function apply(ctx) {
  const cache = new Map()

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_PATH,
    handler: (req, res) => handleRequest(ctx, cache, req, res),
  }))
}

/* ------------------------------------------------------------------ */
/* route                                                               */
/* ------------------------------------------------------------------ */

async function handleRequest(ctx, cache, req, res) {
  let admitted = false
  try {
    admitted = isAdmitted(ctx, req)
  } catch (error) {
    return sendJson(res, 500, failure('admission_unavailable', String(error?.message ?? error)))
  }
  if (!admitted) return sendJson(res, 403, failure('forbidden', '这个接口仅对本机 DSH 界面开放'))

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, failure('method_not_allowed', '仅支持 GET'))
  }

  const query = readQuery(req)
  const sessionId = query.sessionId ?? ''
  const seq = coordinate(query.seq)
  const index = coordinate(query.index)
  if (!sessionId || seq === undefined || index === undefined) {
    return sendJson(res, 400, failure('bad_request', '缺少 sessionId / seq / index'))
  }

  const cacheKey = sessionId + ':' + String(seq) + ':' + String(index)
  const cached = cache.get(cacheKey)
  if (cached !== undefined) return sendJson(res, 200, { ok: true, value: cached })

  const events = optional(ctx, 'sessionQuery')
  if (events === undefined) {
    return sendJson(res, 503, failure('query_unavailable', 'DSH 没有挂载会话查询服务，无法解析文件路径'))
  }

  const abort = new AbortController()
  const stop = () => abort.abort()
  res.once?.('close', stop)

  let value
  try {
    const read = await events.readEvent({ sessionId, seq, before: 0, after: 0 }, abort.signal)
    const target = read?.target
    const data = target?.type === 'deliverables/presented' ? target.data : undefined
    if (!isPresentedData(data)) {
      return sendJson(res, 404, failure('not_found', '这张卡片不来自 present 交付'))
    }
    const file = data.files[index]
    if (!isPresentedFile(file)) {
      return sendJson(res, 404, failure('not_found', '这个交付文件不存在'))
    }
    value = resolvePaths(ctx, file.path, read.session?.cwd)
  } catch (error) {
    if (abort.signal.aborted) return
    return sendJson(res, failureStatus(error), failure('resolve_failed', String(error?.message ?? error)))
  } finally {
    res.off?.('close', stop)
  }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
  cache.set(cacheKey, value)
  return sendJson(res, 200, { ok: true, value })
}

/** Presented paths are workspace-relative; the agent-facing form is the process path. */
function resolvePaths(ctx, presented, sessionCwd) {
  const name = basename(presented)
  const absolute = isAbsolute(presented)
    ? presented
    : (typeof sessionCwd === 'string' && sessionCwd !== '' ? join(sessionCwd, presented) : undefined)
  return { name, path: processPath(ctx, absolute) ?? absolute ?? presented }
}

/** Map a Host path onto the path the Agent's tools see, when the mapping exists. */
function processPath(ctx, absolute) {
  if (absolute === undefined) return undefined
  const filesystem = optional(ctx, 'fs')
  if (filesystem === undefined || typeof filesystem.processPathFromHostPath !== 'function') return undefined
  try {
    const mapped = filesystem.processPathFromHostPath(absolute)
    return typeof mapped === 'string' && mapped !== '' ? mapped : undefined
  } catch {
    return undefined
  }
}

/* ------------------------------------------------------------------ */
/* payload guards                                                      */
/* ------------------------------------------------------------------ */

function isPresentedData(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return typeof value.turn === 'number' && Number.isSafeInteger(value.turn) && value.turn >= 1
    && typeof value.callId === 'string' && value.callId.length > 0 && Array.isArray(value.files)
}

function isPresentedFile(value) {
  return typeof value === 'object' && value !== null && typeof value.path === 'string' && value.path !== ''
}

/* ------------------------------------------------------------------ */
/* plumbing                                                            */
/* ------------------------------------------------------------------ */

function optional(ctx, id) {
  try {
    return ctx.get?.(id)
  } catch {
    return undefined
  }
}

function readQuery(req) {
  try {
    const params = new URL(req.url ?? '/', 'http://dsh.internal').searchParams
    return { sessionId: params.get('sessionId') ?? '', seq: params.get('seq') ?? '', index: params.get('index') ?? '' }
  } catch {
    return { sessionId: '', seq: '', index: '' }
  }
}

function coordinate(raw) {
  if (typeof raw !== 'string' || raw === '') return undefined
  const value = Number(raw)
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function failureStatus(error) {
  if (error?.code === 'SESSION_QUERY_SESSION_NOT_FOUND' || error?.code === 'SESSION_QUERY_EVENT_NOT_FOUND') return 404
  if (error?.name === 'SessionQueryError') return 404
  return 500
}

function isAdmitted(ctx, req) {
  const connection = ctx.connection ?? ctx.get?.('connection')
  if (!connection) return false

  let authentication
  try {
    authentication = ctx.get?.('connection.authentication')
  } catch {
    authentication = undefined
  }

  const refused = (verdict) => verdict !== null && typeof verdict === 'object' && 'rejection' in verdict

  if (typeof connection.requestRejection === 'function') {
    return connection.requestRejection(req) === undefined
  }
  if (typeof connection.admit === 'function') {
    return !refused(connection.admit(req, authentication))
  }
  throw new TypeError('connection exposes neither requestRejection nor admit')
}

function sendJson(res, status, body) {
  try {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(body))
  } catch {
    /* the client may have gone away already */
  }
}

function failure(code, message) {
  return { ok: false, error: { code, message } }
}
