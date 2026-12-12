import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeGitHub, load, openApp, place, stop, trip } from './app.mjs'

const at = (day, o, c) => ({ open: { day, hour: o, minute: 0 }, close: { day, hour: c, minute: 0 } })

test('점심과 저녁을 나눠 여는 곳을 편집기로 저장해도 저녁 시간이 남는다', async () => {
  const { fromSimpleWeek, toSimpleWeek } = await load('/src/lib/hours.ts')
  const periods = [at(1, 12, 15), at(1, 17, 21), at(2, 12, 15)]
  assert.deepEqual(fromSimpleWeek(toSimpleWeek({ periods, source: 'google' }), '메모'), { periods, source: 'manual', note: '메모' })
})

test('구글로 다시 확인해도 넣어 둔 주차비가 남는다', async () => {
  const parking = { status: 'paid', source: 'google', yen: 600, note: '직접 적은 메모' }
  const gh = fakeGitHub(trip({ places: { p1: place('p1', { googlePlaceId: 'g1', parking }), p2: place('p2', { googlePlaceId: 'g2', parking: { status: 'none', source: 'google' } }) } }))
  const app = await openApp(gh)
  app.state().setApiKey('test')
  const github = globalThis.fetch
  globalThis.fetch = (url, opt) =>
    String(url).includes('places.googleapis.com')
      ? Promise.resolve(new Response(JSON.stringify({ id: 'g', displayName: { text: 'p' }, location: { latitude: 43, longitude: 141 }, parkingOptions: { freeParkingLot: true } })))
      : github(url, opt)
  const { verifyPlace } = await load('/src/lib/verify.ts')
  for (const id of ['p1', 'p2']) assert.equal((await verifyPlace(app.state().trip.places[id])).ok, true)
  assert.deepEqual(app.state().trip.places.p1.parking, parking)
  assert.equal(app.state().trip.places.p2.parking.status, 'free')
})

test('연비를 0으로 넣어도 총예산이 숫자로 나온다', async () => {
  const { tripBudget } = await load('/src/lib/budget.ts')
  const t = trip({ budget: { kmPerLiter: 0, rentalYen: 100000 } })
  const plan = { index: 0, stops: [], driveMeters: 100000, tollYen: 0, tollUnknown: 0 }
  const budget = tripBudget(t, [plan])
  assert.equal(budget.total, 100000)
  assert.equal(budget.lines.find((l) => l.key === 'fuel').unit, undefined)
})

test('휴대폰용 일정표에도 운전자 음주 안내가 나온다', async () => {
  const { computeDay } = await load('/src/lib/schedule.ts')
  const { buildMobileHtml } = await load('/src/lib/export.ts')
  const t = trip({ places: { w: place('w', { name: '가짜 와이너리' }), s: place('s', { name: '전망대', location: { lat: 43.2, lng: 141.2 } }) } })
  t.days = [{ ...t.days[0], stops: [stop('1', 'w'), stop('2', 's')] }]
  const html = buildMobileHtml(t, [computeDay(t, {}, 0, true)])
  const card = html.split('class="stop"')[1]
  assert.match(card, /운전자는 한 모금도 안 돼요/)
  assert.doesNotMatch(card, /주차 정보 미확인/) // 준비할 때만 필요한 안내는 계속 뺀다
})
