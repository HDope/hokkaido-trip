import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeGitHub, openApp, trip, wait } from './app.mjs'

const SAVED = 3600 // 저장 대기 2.5초와 합쳐서 다시 저장하는 시간까지

test('다른 기기 내용을 받는 중에 고쳐도 양쪽 수정이 모두 남는다', async () => {
  const gh = fakeGitHub(trip())
  const app = await openApp(gh)
  gh.otherDevice((t) => (t.checklist[0].text = '다른 기기가 고침'))
  gh.beforeRead = () => wait(200)
  app.refresh()
  await wait(100)
  app.edit((t) => (t.days[0].note = '내가 고침'))
  await wait(SAVED + 600)
  assert.equal(gh.trip().checklist[0].text, '다른 기기가 고침')
  assert.equal(gh.trip().days[0].note, '내가 고침')
  assert.equal(app.state().saveStatus, 'saved')
})

test('받다가 끊긴 뒤에 고쳐도 다른 기기 수정이 남는다', async () => {
  const gh = fakeGitHub(trip())
  const app = await openApp(gh)
  gh.otherDevice((t) => (t.checklist[0].text = '다른 기기가 고침'))
  gh.beforeRead = async (name) => {
    if (name === 'trip.json') return
    await wait(50)
    throw new TypeError('끊김')
  }
  app.refresh()
  await wait(150)
  gh.beforeRead = async () => {}
  app.edit((t) => (t.days[0].note = '내가 고침'))
  await wait(SAVED)
  assert.equal(gh.trip().checklist[0].text, '다른 기기가 고침')
  assert.equal(gh.trip().days[0].note, '내가 고침')
})

test('받다가 끊기면 다음에 다시 받는다', async () => {
  const gh = fakeGitHub(trip())
  const app = await openApp(gh)
  gh.otherDevice((t) => (t.checklist[0].text = '다른 기기가 고침'))
  gh.beforeRead = async () => {
    throw new TypeError('끊김')
  }
  app.refresh()
  await wait(50)
  gh.beforeRead = async () => {}
  app.refresh()
  await wait(50)
  assert.equal(app.state().trip.checklist[0].text, '다른 기기가 고침')
})

test('받는 데 오래 걸려 내 저장이 먼저 끝나도 내 수정이 되돌아가지 않는다', async () => {
  const gh = fakeGitHub(trip())
  const app = await openApp(gh)
  gh.commit('routes.json', '{"a":{"minutes":1}}') // 일정은 그대로라 내 저장이 거절되지 않는다
  gh.beforeRead = () => wait(3200)
  app.refresh()
  await wait(50)
  app.edit((t) => (t.days[0].note = '내가 고침'))
  await wait(4200)
  assert.equal(app.state().trip.days[0].note, '내가 고침')
  assert.equal(gh.trip().days[0].note, '내가 고침')
})

test('화면을 떠나면 기다리지 않고 바로 저장한다', async () => {
  const gh = fakeGitHub(trip())
  const app = await openApp(gh)
  app.edit((t) => (t.title = '닫기 직전 수정'))
  app.hide()
  await wait(100)
  assert.equal(gh.trip().title, '닫기 직전 수정')
})

test('저장 전에 닫혔으면 다시 열 때 되살려 다른 기기 수정과 합친다', async () => {
  const gh = fakeGitHub(trip())
  const first = await openApp(gh)
  first.edit((t) => (t.title = '닫기 직전 수정'))
  gh.online = false // 닫히면서 저장 요청이 끊긴다
  first.close()
  await wait(50)
  gh.online = true
  gh.otherDevice((t) => (t.checklist[0].text = '다른 기기가 고침'))

  const again = await openApp(gh, first.storage)
  assert.equal(again.state().trip.title, '닫기 직전 수정')
  await wait(SAVED)
  assert.equal(gh.trip().title, '닫기 직전 수정')
  assert.equal(gh.trip().checklist[0].text, '다른 기기가 고침')

  gh.otherDevice((t) => (t.title = '나중에 바꾼 제목'))
  const third = await openApp(gh, first.storage)
  assert.equal(third.state().trip.title, '나중에 바꾼 제목')
})

test('인터넷 없이 다시 열었다가 연결돼도 저장 못 한 수정을 되살린다', async () => {
  const gh = fakeGitHub(trip())
  const first = await openApp(gh)
  first.edit((t) => (t.title = '닫기 직전 수정'))
  gh.online = false
  first.close()
  await wait(50)
  const again = await openApp(gh, first.storage)
  assert.equal(again.state().saveStatus, 'offline')
  gh.online = true
  again.reconnect()
  await wait(SAVED)
  assert.equal(gh.trip().title, '닫기 직전 수정')
})
