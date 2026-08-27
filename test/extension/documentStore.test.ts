import { describe, it, expect, vi } from 'vitest'
import { DocumentStore } from '../../src/extension/documentStore'

const SRC = '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1'

describe('DocumentStore', () => {
  it('returns a model for a document', async () => {
    const store = new DocumentStore()
    const m = await store.getModel('a.dsf', SRC)
    expect(m.locations.length).toBe(2)
    store.dispose()
  })

  it('caches the model for unchanged text', async () => {
    const store = new DocumentStore()
    const first = await store.getModel('a.dsf', SRC)
    const second = await store.getModel('a.dsf', SRC)
    expect(second).toBe(first)
    store.dispose()
  })

  it('reparses when the text changes', async () => {
    const store = new DocumentStore()
    const first = await store.getModel('a.dsf', SRC)
    const second = await store.getModel('a.dsf', SRC + '\n/2')
    expect(second).not.toBe(first)
    expect(second.locations.length).toBe(3)
    store.dispose()
  })

  it('notifies listeners when a model is produced', async () => {
    const store = new DocumentStore()
    const seen = vi.fn()
    store.onModel(seen)
    await store.getModel('a.dsf', SRC)
    expect(seen).toHaveBeenCalledWith('a.dsf', expect.objectContaining({ locations: expect.any(Array) }))
    store.dispose()
  })

  it('stops notifying after the listener is disposed', async () => {
    const store = new DocumentStore()
    const seen = vi.fn()
    store.onModel(seen)()
    await store.getModel('a.dsf', SRC)
    expect(seen).not.toHaveBeenCalled()
    store.dispose()
  })

  it('keeps the last good model available after a broken parse', async () => {
    const store = new DocumentStore()
    await store.getModel('a.dsf', SRC)
    // An unbalanced #endif is a parse-integrity error (blocksModel), unlike
    // a merely undefined symbol, so this parse must not become last good.
    await store.getModel('a.dsf', '#endif\n/CON\n/0\nN lBroken')
    expect(store.getLastGood('a.dsf')!.locations.length).toBe(2)
    store.dispose()
  })

  it('treats a parse with no errors as the new last good model', async () => {
    const store = new DocumentStore()
    await store.getModel('a.dsf', SRC)
    await store.getModel('a.dsf', SRC + '\n/2')
    expect(store.getLastGood('a.dsf')!.locations.length).toBe(3)
    store.dispose()
  })

  it('reparses when options change even if text does not', async () => {
    const src = '/CON\n/20\n#ifdef "plus3"\n/21\n#endif'
    const store = new DocumentStore()
    // Both targets are named explicitly. With no target at all nothing is
    // defined, so neither branch is taken and the two parses would agree -
    // which would make this test pass without proving a reparse happened.
    store.setOptions('a.dsf', { target: 'plus3' })
    const a = await store.getModel('a.dsf', src)
    store.setOptions('a.dsf', { target: 'c64' })
    const b = await store.getModel('a.dsf', src)
    expect(a.locations.filter((l) => l.active).length).toBe(2)
    expect(b.locations.filter((l) => l.active).length).toBe(1)
    expect(b).not.toBe(a)
    store.dispose()
  })

  it('drops cached state on invalidate', async () => {
    const store = new DocumentStore()
    await store.getModel('a.dsf', SRC)
    store.invalidate('a.dsf')
    expect(store.getCached('a.dsf')).toBeUndefined()
    store.dispose()
  })

  it('isolates listener failures so one throwing does not stop the others', async () => {
    const store = new DocumentStore()
    const first = vi.fn(() => {
      throw new Error('first listener failed')
    })
    const second = vi.fn()
    store.onModel(first)
    store.onModel(second)
    const model = await store.getModel('a.dsf', SRC)
    expect(first).toHaveBeenCalledWith('a.dsf', model)
    expect(second).toHaveBeenCalledWith('a.dsf', model)
    expect(model).toBeDefined()
    store.dispose()
  })

  it('returns undefined for getLastGood after an errored first parse', async () => {
    const store = new DocumentStore()
    // Same reasoning as above: only a blocksModel error should suppress
    // lastGood, so the fixture needs an unbalanced #endif, not just an
    // undefined symbol.
    await store.getModel('a.dsf', '#endif\n/CON\n/0\nN lBroken')
    expect(store.getLastGood('a.dsf')).toBeUndefined()
    store.dispose()
  })

  it('updates last good model when parse has warnings but no errors', async () => {
    const store = new DocumentStore()
    const src = '/PRO 0\n> _ _ AT'
    const m = await store.getModel('a.dsf', src)
    const hasErrors = m.problems.some((p) => p.severity === 'error')
    const hasWarnings = m.problems.some((p) => p.severity === 'warning')
    expect(hasErrors).toBe(false)
    expect(hasWarnings).toBe(true)
    expect(store.getLastGood('a.dsf')).toBe(m)
    store.dispose()
  })
})

describe('lastGood is gated on blocksModel, not on severity', () => {
  // The map renders from the most recent model that parsed. Gating that on
  // severity meant any error anywhere froze the map, which is why a single
  // false positive on CARRIED could stop the map updating at all. Parity
  // checks report defects that compile-block DRC but parse fine here.
  it('keeps updating lastGood when an error does not block the model', async () => {
    const store = new DocumentStore()
    const a = await store.getModel('a.dsf', '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1\nS 0')
    expect(store.getLastGood('a.dsf')).toBe(a)

    // A condact naming a symbol that is never defined yields
    // undefined-symbol at severity 'error', but that code is deliberately
    // absent from MODEL_BLOCKING_CODES: it stops DRC but parses fine here,
    // so it must not pin lastGood to the earlier model.
    const b = await store.getModel(
      'a.dsf',
      '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1\nS 0\n/PRO 0\n> _ _\nOK\nSET NEVERDEFINED',
    )
    expect(b.problems.some((p) => p.code === 'undefined-symbol' && p.severity === 'error')).toBe(true)
    expect(store.getLastGood('a.dsf')).toBe(b)
    store.dispose()
  })

  it('pins lastGood when a blocking error appears', async () => {
    const store = new DocumentStore()
    const good = await store.getModel('a.dsf', '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1\nS 0')
    // An unbalanced #endif is a parse-integrity error and sets blocksModel.
    await store.getModel('a.dsf', '#endif\n/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1\nS 0')
    expect(store.getLastGood('a.dsf')).toBe(good)
    store.dispose()
  })

  // obj-columns is emitted at two severities for two different situations
  // (see src/core/obj.ts): too few columns is an 'error' and leaves the row
  // unparsed, while extra leading columns is a 'warning' and still builds
  // the object fully. Matching MODEL_BLOCKING_CODES by code alone would mark
  // both as blocking; only the 'error' variant may.
  const BASE = '/VOC\nN 2 noun\n/CON\n/0\nN 1\n/1\nS 0'
  const EIGHTEEN_BLANKS = Array(18).fill('_').join(' ')

  it('pins lastGood on an /OBJ row with too few columns (obj-columns error)', async () => {
    const store = new DocumentStore()
    const good = await store.getModel('a.dsf', BASE)
    const b = await store.getModel('a.dsf', `${BASE}\n/OBJ\n/0 1 1 _ _ A _`)
    expect(b.problems.some((p) => p.code === 'obj-columns' && p.severity === 'error')).toBe(true)
    expect(store.getLastGood('a.dsf')).toBe(good)
    store.dispose()
  })

  it('keeps updating lastGood on an /OBJ row with extra leading columns (obj-columns warning)', async () => {
    const store = new DocumentStore()
    const a = await store.getModel('a.dsf', BASE)
    expect(store.getLastGood('a.dsf')).toBe(a)
    const b = await store.getModel('a.dsf', `${BASE}\n/OBJ\n/0 99 1 5 ${EIGHTEEN_BLANKS} A _`)
    expect(b.problems.some((p) => p.code === 'obj-columns' && p.severity === 'warning')).toBe(true)
    expect(b.problems.some((p) => p.code === 'obj-columns' && p.severity === 'error')).toBe(false)
    expect(store.getLastGood('a.dsf')).toBe(b)
    store.dispose()
  })
})
