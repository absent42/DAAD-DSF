import { describe, it, expect, vi, beforeEach } from 'vitest'

const files = new Map<string, Uint8Array>()

vi.mock('vscode', () => ({
  Uri: { file: (p: string) => ({ fsPath: p, toString: () => p }) },
  workspace: {
    fs: {
      readFile: async (uri: { fsPath: string }) => {
        const data = files.get(uri.fsPath)
        if (data === undefined) throw new Error('ENOENT')
        return data
      },
      writeFile: async (uri: { fsPath: string }, data: Uint8Array) => {
        files.set(uri.fsPath, data)
      },
    },
  },
}))

const { readSidecar, writeSidecar } = await import('../../src/extension/sidecarIo')
const { emptySidecar } = await import('../../src/core/sidecar')

describe('sidecarIo', () => {
  beforeEach(() => files.clear())

  it('returns an empty sidecar when the file is absent', async () => {
    expect(await readSidecar('/g/test.dsf')).toEqual(emptySidecar())
  })

  it('round trips through the filesystem', async () => {
    const s = emptySidecar()
    s.buildTarget = 'plus3'
    s.positions['3'] = { x: 1, y: 2, name: 'lHall' }
    await writeSidecar('/g/test.dsf', s)
    expect(await readSidecar('/g/test.dsf')).toEqual(s)
  })

  it('writes to the sidecar path, not the source path', async () => {
    await writeSidecar('/g/test.dsf', emptySidecar())
    expect(files.has('/g/test.dsf.daadmap.json')).toBe(true)
    expect(files.has('/g/test.dsf')).toBe(false)
  })

  it('returns an empty sidecar rather than throwing on corrupt content', async () => {
    files.set('/g/test.dsf.daadmap.json', new TextEncoder().encode('{oops'))
    expect(await readSidecar('/g/test.dsf')).toEqual(emptySidecar())
  })
})
