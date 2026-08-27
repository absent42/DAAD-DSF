import * as vscode from 'vscode'
import { DocumentStore } from './documentStore'
import { registerProviders, refreshDiagnostics } from './providers'
import { MapPanel } from './mapPanel'
import { resolveOptions } from './options'

const DEBOUNCE_MS = 300

export function activate(context: vscode.ExtensionContext): void {
  const store = new DocumentStore()
  context.subscriptions.push({ dispose: () => store.dispose() })

  const diagnostics = registerProviders(context, store)

  const timers = new Map<string, NodeJS.Timeout>()

  type Reason = 'change' | 'save' | 'open'

  const mapShouldRefresh = (reason: Reason): boolean => {
    const mode = vscode.workspace
      .getConfiguration('daad.map')
      .get<string>('updateMode', 'live')
    if (mode === 'manual') return reason === 'open'
    if (mode === 'onSave') return reason !== 'change'
    return true
  }

  // daad.buildTarget and daad.language must apply to every document from
  // the start, not only once its map panel happens to be opened (MapPanel
  // is otherwise the only caller of store.setOptions) - otherwise
  // diagnostics, hover, semantic tokens and the outline silently analyse
  // against target: null regardless of what the user configured.
  const schedule = (doc: vscode.TextDocument, reason: Reason) => {
    if (doc.languageId !== 'daad-dsf') return
    const key = doc.uri.toString()
    const existing = timers.get(key)
    if (existing !== undefined) clearTimeout(existing)
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key)
        void (async () => {
          store.setOptions(key, await resolveOptions(doc))
          void refreshDiagnostics(store, diagnostics, doc)
          if (mapShouldRefresh(reason)) void MapPanel.refresh(doc)
        })()
      }, DEBOUNCE_MS),
    )
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('daad.showMap', async () => {
      const editor = vscode.window.activeTextEditor
      if (editor === undefined || editor.document.languageId !== 'daad-dsf') {
        void vscode.window.showInformationMessage('Open a DAAD DSF file to show its map.')
        return
      }
      await MapPanel.show(context, store, editor.document)
    }),
  )

  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((e) => schedule(e.document, 'change')),
    vscode.workspace.onDidSaveTextDocument((doc) => schedule(doc, 'save')),
    vscode.workspace.onDidOpenTextDocument((doc) => schedule(doc, 'open')),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const key = doc.uri.toString()
      const pending = timers.get(key)
      if (pending !== undefined) {
        clearTimeout(pending)
        timers.delete(key)
      }
      diagnostics.delete(doc.uri)
      store.invalidate(key)
    }),
    // Changing a daad.* setting (including via the sidecar-backed map
    // dropdown's underlying config, or the user's own settings.json) does
    // not otherwise refresh anything until the next keystroke. Reason
    // 'open' is used deliberately: mapShouldRefresh treats it as always
    // refreshing the map, even in 'manual' update mode, since a setting
    // change is an explicit action, not an edit the author is mid-typing.
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('daad')) return
      for (const doc of vscode.workspace.textDocuments) schedule(doc, 'open')
    }),
  )

  for (const doc of vscode.workspace.textDocuments) schedule(doc, 'open')
}

export function deactivate(): void {
  // Everything is registered through context.subscriptions.
}
