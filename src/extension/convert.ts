import * as vscode from 'vscode'
import type { Pos, Range, Severity } from '../core/model'

export function toVsPos(p: Pos): vscode.Position {
  return new vscode.Position(p.line, p.character)
}

export function toVsRange(r: Range): vscode.Range {
  return new vscode.Range(
    r.start.line, r.start.character, r.end.line, r.end.character,
  )
}

export function toVsSeverity(s: Severity): vscode.DiagnosticSeverity {
  if (s === 'error') return vscode.DiagnosticSeverity.Error
  if (s === 'warning') return vscode.DiagnosticSeverity.Warning
  return vscode.DiagnosticSeverity.Hint
}
