import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load, stop, trip } from './app.mjs'

const { mergeTrips } = await load('/src/lib/merge.ts')
const base = trip()
base.days[0].stops = [stop('a', 'p1'), stop('x', 'p2'), stop('b', 'p3')]
const where = (t, id) => t.days.filter((d) => d.stops.some((s) => s.id === id)).map((d) => d.id)
const find = (t, id) => t.days.flatMap((d) => d.stops).find((s) => s.id === id)
const move = (t, id, to) => {
  const s = find(t, id)
  for (const d of t.days) d.stops = d.stops.filter((x) => x.id !== id)
  t.days.find((d) => d.id === to).stops.push(s)
}

for (const mover of ['local', 'remote']) {
  test(`한쪽(${mover})이 다른 날로 옮긴 카드에 반대쪽 메모가 따라간다`, () => {
    const moved = structuredClone(base)
    const noted = structuredClone(base)
    move(moved, 'x', 'd2')
    find(noted, 'x').note = '예약번호 123'
    const { trip: out, conflicts } = mover === 'local' ? mergeTrips(base, moved, noted) : mergeTrips(base, noted, moved)
    assert.deepEqual(where(out, 'x'), ['d2'])
    assert.equal(find(out, 'x').note, '예약번호 123')
    assert.equal(conflicts, 0)
  })
}

test('양쪽이 서로 다른 날로 옮기면 다른 기기 쪽을 따르고 겹쳤다고 알린다', () => {
  const local = structuredClone(base)
  const remote = structuredClone(base)
  move(local, 'x', 'd2')
  move(remote, 'x', 'd3')
  find(local, 'x').note = '내 메모'
  const { trip: out, conflicts } = mergeTrips(base, local, remote)
  assert.deepEqual(where(out, 'x'), ['d3'])
  assert.equal(find(out, 'x').note, '내 메모')
  assert.equal(conflicts, 1)
})
