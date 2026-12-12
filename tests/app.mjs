// 앱 코드를 브라우저 없이 그대로 불러오고, GitHub 저장소는 메모리에 흉내 낸다
import { createHash } from 'node:crypto'
import { createServer } from 'vite'

const realTimeout = globalThis.setTimeout
export const wait = (ms) => new Promise((r) => realTimeout(r, ms))
const sha = (s) => createHash('sha1').update(s).digest('hex')

const server = await createServer({
  configFile: false,
  root: new URL('..', import.meta.url).pathname,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
})
export const load = (path) => server.ssrLoadModule(path)

/** 저장할 때 파일 정보(sha)가 최신이 아니면 409 로 거절하는 저장소 */
export function fakeGitHub(trip) {
  const files = { 'trip.json': JSON.stringify(trip), 'routes.json': '{}', 'settings.json': '{"k":""}' }
  let head = { sha: sha('start') }
  let n = 0
  const gh = {
    online: true,
    beforeRead: async () => {}, // 파일 하나를 내려주기 직전에 할 일
    trip: () => JSON.parse(files['trip.json']),
    commit(name, text) {
      files[name] = text
      head = { sha: sha(`${name}${text}${n++}`), parents: [{ sha: head.sha }] }
      return head
    },
    /** 다른 기기가 일정을 고쳐 저장 */
    otherDevice(edit) {
      const t = gh.trip()
      edit(t)
      t.updatedAt = `other-${n}`
      gh.commit('trip.json', JSON.stringify(t))
    },
    async fetch(url, opt = {}) {
      if (!gh.online) throw new TypeError('offline')
      const res = (status, body, headers = {}) => ({
        status,
        ok: status >= 200 && status < 300,
        headers: { get: (k) => headers[k] ?? null },
        json: async () => body,
        text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
      })
      if (url.includes('/commits/main')) return opt.headers['If-None-Match'] === head.sha ? res(304) : res(200, head.sha, { ETag: head.sha })
      const name = decodeURIComponent(url.split('/contents/')[1]).split('?')[0]
      if (opt.method === 'PUT') {
        const body = JSON.parse(opt.body)
        if (files[name] !== undefined && body.sha !== sha(files[name])) return res(409, {})
        const text = Buffer.from(body.content, 'base64').toString()
        return res(200, { commit: gh.commit(name, text), content: { sha: sha(text) } })
      }
      const text = files[name]
      await gh.beforeRead(name)
      if (text === undefined) return res(404, {})
      return res(200, { sha: sha(text), content: Buffer.from(text).toString('base64'), size: text.length })
    },
  }
  return gh
}

let timers = []

/** 앱을 새로 연다. 앞서 연 앱은 닫힌 것으로 친다. 같은 storage 를 넘기면 같은 기기에서 다시 연 것과 같다 */
export async function openApp(gh, storage = new Map([['hk-cloud', JSON.stringify({ repo: 'x/y', token: 't' })]])) {
  timers.forEach(clearTimeout)
  timers = []
  const listeners = {}
  const on = (e, f) => (listeners[e] ??= []).push(f)
  const fire = (e) => (listeners[e] ?? []).forEach((f) => f())
  Object.assign(globalThis, {
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {} },
    window: { addEventListener: on, removeEventListener() {} },
    document: { hidden: false, addEventListener: on },
    location: { hash: '', pathname: '/', search: '', origin: 'http://x' },
    history: { replaceState() {} },
    matchMedia: () => ({ matches: false }),
    setTimeout(f, ms, ...args) {
      const t = realTimeout(f, ms, ...args)
      timers.push(t)
      return t
    },
    setInterval: () => 0, // 주기적으로 받아오기는 refresh() 로 대신한다
    fetch: (url, opt) => gh.fetch(url, opt),
  })
  server.moduleGraph.invalidateAll()
  const { useStore } = await load('/src/store.ts')
  await useStore.getState().load()
  await wait(20)
  const hide = () => {
    document.hidden = true
    fire('visibilitychange')
    fire('pagehide')
  }
  return {
    storage,
    state: () => useStore.getState(),
    edit: (fn) => useStore.getState().mutate(fn),
    refresh: () => fire('focus'),
    reconnect: () => fire('online'),
    /** 다른 앱으로 넘어간다 */
    hide,
    /** 탭을 닫는다. 기다리던 일은 모두 사라진다 */
    close() {
      hide()
      timers.forEach(clearTimeout)
    },
  }
}

export const place = (id, more = {}) => ({ id, name: id, kind: 'sight', location: { lat: 43, lng: 141 }, defaultStay: 30, ...more })
export const stop = (id, placeId, more = {}) => ({ id, placeId, stay: 30, ...more })
export const trip = (more = {}) => ({
  version: 1,
  title: '원래 제목',
  startDate: '2027-07-04',
  days: [
    { id: 'd1', startTime: '09:00', stops: [], note: '' },
    { id: 'd2', startTime: '09:00', stops: [], note: '' },
    { id: 'd3', startTime: '09:00', stops: [], note: '' },
  ],
  places: {},
  wishlist: [],
  checklist: [{ id: 'c1', text: '원래 할 일', done: false }],
  settings: {},
  updatedAt: 'start',
  ...more,
})
