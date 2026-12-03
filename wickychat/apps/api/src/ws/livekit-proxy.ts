import type { AppContext } from '../core/context'
import type { App } from '../core/http'

const PATHS = ['/livekit/rtc', '/livekit/rtc/v1']

export async function registerLiveKitProxy(app: App, ctx: AppContext) {
  const target = ctx.config.LIVEKIT_URL?.replace(/\/+$/, '')
  if (!target) return
  const wsBase = target.replace(/^http/, 'ws')
  const httpBase = target.replace(/^ws/, 'http')
  const upstreamPath = (url: string) => {
    const u = new URL(url, 'http://x')
    return `${u.pathname.replace(/^\/livekit/, '')}${u.search}`
  }

  for (const path of PATHS) {
    app.get(`${path}/validate`, async (req, reply) => {
      try {
        const r = await fetch(`${httpBase}${upstreamPath(req.url)}`, {
          signal: AbortSignal.timeout(10_000),
        })
        reply
          .code(r.status)
          .header('access-control-allow-origin', '*')
          .header('content-type', r.headers.get('content-type') ?? 'text/plain')
        return await r.text()
      } catch {
        reply.code(502).header('access-control-allow-origin', '*')
        return 'Call server unreachable'
      }
    })

    app.get(path, { websocket: true }, (socket, req) => {
      const up = new WebSocket(`${wsBase}${upstreamPath(req.url)}`)
      up.binaryType = 'arraybuffer'
      const early: (Buffer | string)[] = []
      let closed = false
      const shut = (code = 1000, reason = '') => {
        if (closed) return
        closed = true
        const c = code === 1005 || code === 1006 || code < 1000 ? 1011 : code
        try {
          socket.close(c, reason.slice(0, 120))
        } catch {}
        try {
          up.close(c === 1011 ? 1000 : c, reason.slice(0, 120))
        } catch {}
      }

      socket.on('message', (data, isBinary) => {
        const msg = isBinary ? (data as Buffer) : data.toString()
        if (up.readyState === WebSocket.OPEN) up.send(msg)
        else if (up.readyState === WebSocket.CONNECTING && early.length < 64) early.push(msg)
      })
      socket.on('close', (code, reason) => shut(code, reason.toString()))
      socket.on('error', () => shut(1011))

      up.onopen = () => {
        for (const m of early.splice(0)) up.send(m)
      }
      up.onmessage = (e) => {
        if (socket.readyState !== socket.OPEN) return
        if (typeof e.data === 'string') socket.send(e.data)
        else socket.send(Buffer.from(e.data as ArrayBuffer), { binary: true })
      }
      up.onclose = (e) => shut(e.code, e.reason)
      up.onerror = () => {
        ctx.log.warn('livekit proxy upstream error')
        shut(1011)
      }
    })
  }
}
