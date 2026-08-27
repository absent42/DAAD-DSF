import { describe, it, expect } from 'vitest'
import { scanSections } from '../../src/core/sections'

function scan(src: string) {
  return scanSections(
    src.split('\n').map((text, line) => ({ text, line })),
  )
}

describe('scanSections', () => {
  it('assigns lines to the section that precedes them', () => {
    const out = scan('/CON\n/0\nN 1')
    expect(out.filter((l) => !l.isHeader).map((l) => l.section)).toEqual([
      'CON',
      'CON',
    ])
  })

  it('recognises a header that is not at line start', () => {
    const out = scan('/OBJ\n/8 23 23 _ _ ZAPAT _ /PRO 0\n_ _')
    const header = out.find((l) => l.isHeader && l.section === 'PRO')
    expect(header).toBeDefined()
    expect(header!.procId).toBe(0)
  })

  it('assigns data before a mid-line header to the previous section', () => {
    const out = scan('/OBJ\n/8 23 23 _ _ ZAPAT _ /PRO 0')
    const objRow = out.find((l) => !l.isHeader && l.section === 'OBJ')
    expect(objRow).toBeDefined()
    expect(objRow!.text.trim()).toBe('/8 23 23 _ _ ZAPAT _')
  })

  it('assigns lines after a mid-line header to the new section', () => {
    const out = scan('/OBJ\n/8 1 1 _ _ KEY _ /PRO 0\n_ _')
    const after = out.filter((l) => !l.isHeader && l.section === 'PRO')
    expect(after.map((l) => l.text.trim())).toEqual(['_ _'])
  })

  it('captures the process number', () => {
    const out = scan('/PRO 12\n_ _')
    expect(out[0]!.procId).toBe(12)
  })

  it('does not treat a section name inside a quoted string as a header', () => {
    const out = scan('/LTX\n/0 "the sign reads 50/CON in faded paint"')
    expect(out.filter((l) => l.isHeader).length).toBe(1)
    expect(out[1]!.section).toBe('LTX')
  })

  it('marks lines before any header with a null section', () => {
    const out = scan('#define lHall 3\n/CON')
    expect(out[0]!.section).toBeNull()
  })

  it('strips comments from emitted text', () => {
    const out = scan('/CON\nN 1  ; north')
    expect(out[1]!.text).toBe('N 1  ')
  })

  it('keeps the unstripped line as raw', () => {
    const out = scan('/PRO 12 ; Move Overrides')
    expect(out[0]!.raw).toBe('/PRO 12 ; Move Overrides')
  })

  it('does not treat a section name inside a quoted string as a header even after a space', () => {
    const out = scan('/LTX\n/0 "go to /CON now"')
    expect(out.filter((l) => l.isHeader).length).toBe(1)
    expect(out[1]!.section).toBe('LTX')
  })

  it('propagates the active flag onto emitted lines', () => {
    const out = scanSections([
      { text: '/CON', line: 0, active: true },
      { text: '/21', line: 1, active: false },
    ])
    expect(out[1]!.active).toBe(false)
  })

  it('recognises /END as a section', () => {
    const out = scan('/CON\n/0\n/END')
    expect(out.find((l) => l.isHeader && l.section === 'END')).toBeDefined()
  })

  it('recognises two headers on one line', () => {
    const out = scan('/CON /OBJ')
    const headers = out.filter((l) => l.isHeader)
    expect(headers.length).toBe(2)
    expect(headers[0]!.section).toBe('CON')
    expect(headers[1]!.section).toBe('OBJ')
  })

  it('assigns data between two headers to the first header section', () => {
    const out = scan('/CON X /OBJ')
    const conData = out.filter((l) => !l.isHeader && l.section === 'CON')
    expect(conData.length).toBe(1)
    expect(conData[0]!.text.trim()).toBe('X')
  })

  it('assigns data after second header to the second header section', () => {
    const out = scan('/CON /OBJ Y')
    const objData = out.filter((l) => !l.isHeader && l.section === 'OBJ')
    expect(objData.length).toBe(1)
    expect(objData[0]!.text.trim()).toBe('Y')
  })

  it('treats a mid-line header row text as the full line, not just the header token', () => {
    const out = scan('/OBJ\n/8 23 23 _ _ ZAPAT _ /PRO 0')
    const header = out.find((l) => l.isHeader && l.section === 'PRO')
    const dataBefore = out.find((l) => !l.isHeader && l.section === 'OBJ')
    expect(header!.text).toBe('/8 23 23 _ _ ZAPAT _ /PRO 0')
    expect(dataBefore!.text.trim()).toBe('/8 23 23 _ _ ZAPAT _')
  })
})
