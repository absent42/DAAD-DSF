import * as vscode from 'vscode'
import type { AnalyzeOptions } from '../core/model'
import { readSidecar } from './sidecarIo'

/**
 * Resolves the build target and language for a document from the sidecar
 * override and the daad.* configuration, using the same formula MapPanel
 * uses for its own in-memory sidecar, so language features (diagnostics,
 * hover, semantic tokens, the outline) and the map panel cannot silently
 * disagree about the active target.
 *
 * The setting applies only when the sidecar holds no choice at all. A
 * sidecar null is the reader having chosen "no target defined", and ??
 * would let the setting override it.
 */
export function targetFrom(
  sidecarTarget: string | null | undefined,
  configured: string | undefined,
): string | null {
  if (sidecarTarget !== undefined) return sidecarTarget
  return configured ?? null
}

export async function resolveOptions(
  doc: Pick<vscode.TextDocument, 'uri'>,
): Promise<AnalyzeOptions> {
  const config = vscode.workspace.getConfiguration('daad')
  const sidecar = await readSidecar(doc.uri.fsPath)
  return {
    target: targetFrom(sidecar.buildTarget, config.get<string>('buildTarget')),
    language: config.get<string>('language') ?? null,
  }
}
