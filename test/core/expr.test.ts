import { describe, it, expect } from 'vitest'
import { evaluateExpression, evaluateDefines } from '../../src/core/expr'

const none = () => null

describe('evaluateExpression', () => {
  it('evaluates a literal', () => {
    expect(evaluateExpression('3', none)).toBe(3)
  })

  it('evaluates subtraction over a symbol', () => {
    expect(evaluateExpression('COLS-13', (n) => (n === 'COLS' ? 32 : null))).toBe(19)
  })

  it('evaluates multiplication and division with precedence', () => {
    expect(evaluateExpression('2+3*4', none)).toBe(14)
    expect(evaluateExpression('hours/2', (n) => (n === 'hours' ? 24 : null))).toBe(12)
  })

  it('honours parentheses', () => {
    expect(evaluateExpression('(2+3)*4', none)).toBe(20)
  })

  it('returns null for an unresolved symbol', () => {
    expect(evaluateExpression('MISSING+1', none)).toBeNull()
  })

  it('returns null for malformed input rather than throwing', () => {
    expect(evaluateExpression('2+', none)).toBeNull()
    expect(evaluateExpression('', none)).toBeNull()
    expect(evaluateExpression('2 3', none)).toBeNull()
    expect(evaluateExpression('2+3)', none)).toBeNull()
  })

  it('truncates division toward zero, matching integer semantics', () => {
    expect(evaluateExpression('7/2', none)).toBe(3)
    expect(evaluateExpression('-7/2', none)).toBe(-3)
    expect(evaluateExpression('7/-2', none)).toBe(-3)
  })
})

describe('evaluateDefines', () => {
  const def = (name: string, rawValue: string) => ({
    name, rawValue, line: 0, start: 0, end: 0,
  })

  it('resolves a chain of dependent defines in any order', () => {
    const { values } = evaluateDefines([
      def('weekendHours', 'days*hours'),
      def('hours', '24'),
      def('days', '2'),
    ])
    expect(values['weekendHours']).toBe(48)
  })

  it('reports a cyclic define and leaves its value null', () => {
    const { values, cycles } = evaluateDefines([
      def('a', 'b+1'),
      def('b', 'a+1'),
    ])
    expect(cycles.sort()).toEqual(['a', 'b'])
    expect(values['a']).toBeNull()
  })

  it('leaves an unresolvable reference null without failing others', () => {
    const { values } = evaluateDefines([def('a', 'MISSING'), def('b', '5')])
    expect(values['a']).toBeNull()
    expect(values['b']).toBe(5)
  })
})
