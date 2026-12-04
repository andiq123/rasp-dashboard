import type { LinkUptime, Service } from '@/api/types'

/**
 * live: reachable · pending: connected, route not confirmed yet · starting: tunnel coming up
 * down: broken and needs attention · stopped: the app is off, so the link is expected to be off
 */
export type PublicLinkState = 'live' | 'pending' | 'starting' | 'down' | 'stopped'
export type PublicLink = {
  key: string
  name: string
  /** Service page, where the link is fixed. */
  to: string
  state: PublicLinkState
  /** Short reason shown next to the name. */
  note: string
  /** Full detail for the tooltip. */
  detail: string
}

const order: Record<PublicLinkState, number> = { down: 0, starting: 1, pending: 2, live: 3, stopped: 4 }

/**
 * One row per public link, worst first. Two sources are combined: what the
 * tunnel process reports, and the check made from the internet every 2 minutes.
 * The outside check wins when it exists, because it is what visitors see.
 */
export function publicLinks(services: Service[], uptime: LinkUptime[] = []): PublicLink[] {
  return services
    .filter((s) => s.public_url || s.tunnel_active)
    .map((s) => {
      const seen = uptime.find((u) => u.group === s.group && u.slug === s.slug && u.checks > 0)
      // A link without a tunnel process (own reverse proxy) is judged by the outside check alone.
      const tunneled = !!s.tunnel_active || !!s.tunnel_state && s.tunnel_state !== 'inactive'
      const connected = !!s.tunnel_connected || s.tunnel_state === 'connected'
      let state: PublicLinkState
      let note: string
      let detail = s.public_url || ''
      if (!s.running) {
        state = 'stopped'; note = 'App stopped'
      } else if (tunneled && s.tunnel_state === 'misconfigured') {
        state = 'down'; note = 'Tunnel misconfigured'; detail = 'The Cloudflare tunnel token or hostname does not match'
      } else if (tunneled && !connected && s.tunnel_state === 'starting' && seen && !seen.up) {
        // Still "starting" after the outside check failed: it is stuck, not on its way.
        state = 'down'; note = 'Tunnel not connecting'; detail = seen.error || 'cloudflared has not registered with Cloudflare and the link does not answer'
      } else if (tunneled && !connected && s.tunnel_state === 'starting') {
        state = 'starting'; note = 'Connecting'; detail = 'cloudflared is registering with Cloudflare'
      } else if (tunneled && !connected) {
        state = 'down'; note = 'Tunnel disconnected'; detail = 'The local tunnel process is not registered with Cloudflare'
      } else if (seen && !seen.up) {
        state = 'down'; note = seen.status ? `HTTP ${seen.status}` : 'Not reachable'; detail = seen.error || `${seen.url} answered HTTP ${seen.status}`
      } else if (seen?.up) {
        state = 'live'; note = seen.latency_ms ? `${seen.latency_ms} ms` : 'Live'
      } else if (s.tunnel_verified) {
        state = 'live'; note = 'Live'
      } else {
        state = 'pending'; note = tunneled ? 'Route pending' : 'Checking'; detail = 'Waiting for the first check from the internet'
      }
      return { key: `${s.group}/${s.slug}`, name: s.name || s.slug, to: `/projects/${encodeURIComponent(s.group || '')}/${encodeURIComponent(s.slug)}`, state, note, detail }
    })
    .sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name))
}
