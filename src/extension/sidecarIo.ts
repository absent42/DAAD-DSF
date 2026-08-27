import * as vscode from 'vscode'
import type { Sidecar } from '../core/sidecar'
import { emptySidecar, parseSidecar, serialiseSidecar, sidecarPathFor } from '../core/sidecar'

export async function readSidecar(sourcePath: string): Promise<Sidecar> {
  try {
    const uri = vscode.Uri.file(sidecarPathFor(sourcePath))
    const bytes = await vscode.workspace.fs.readFile(uri)
    return parseSidecar(new TextDecoder().decode(bytes))
  } catch {
    return emptySidecar()
  }
}

export async function writeSidecar(
  sourcePath: string,
  sidecar: Sidecar,
): Promise<void> {
  const uri = vscode.Uri.file(sidecarPathFor(sourcePath))
  const bytes = new TextEncoder().encode(serialiseSidecar(sidecar))
  await vscode.workspace.fs.writeFile(uri, bytes)
}
