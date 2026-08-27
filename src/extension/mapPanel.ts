import { readFileSync } from 'node:fs'
import * as vscode from 'vscode'
import type { DocumentStore } from './documentStore'
import { project } from '../core/map/project'
import type { Sidecar } from '../core/sidecar'
import { emptySidecar } from '../core/sidecar'
import { readSidecar, writeSidecar } from './sidecarIo'
import { targetFrom } from './options'

interface PinMessage {
  type: 'pin'
  positions: Record<string, { x: number; y: number; name: string }>
}

type Incoming =
  | { type: 'ready' }
  | { type: 'refresh' }
  | { type: 'reveal'; line: number }
  | PinMessage
  | { type: 'setTarget'; target: string | null }

export class MapPanel {
  private static current: MapPanel | undefined

  private sidecar: Sidecar = emptySidecar()
  private sidecarFor: string | undefined
  private pinsSent = false
  private disposables: vscode.Disposable[] = []
  private saveTimer: NodeJS.Timeout | undefined
  private pendingSave: { path: string; sidecar: Sidecar } | undefined

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private readonly store: DocumentStore,
    private doc: vscode.TextDocument,
  ) {
    this.panel.webview.html = this.html()

    this.disposables.push(
      this.panel.onDidDispose(() => this.dispose()),
      this.panel.webview.onDidReceiveMessage((m: Incoming) => void this.onMessage(m)),
    )
  }

  static async show(
    context: vscode.ExtensionContext,
    store: DocumentStore,
    doc: vscode.TextDocument,
  ): Promise<void> {
    if (MapPanel.current !== undefined) {
      MapPanel.current.doc = doc
      MapPanel.current.panel.reveal(vscode.ViewColumn.Beside)
      await MapPanel.current.update(doc)
      return
    }

    const panel = vscode.window.createWebviewPanel(
      'daadMap',
      'DAAD Map',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'dist'),
          vscode.Uri.joinPath(context.extensionUri, 'src', 'webview'),
        ],
      },
    )

    MapPanel.current = new MapPanel(panel, context, store, doc)
    await MapPanel.current.update(doc)
  }

  static async refresh(doc: vscode.TextDocument): Promise<void> {
    if (MapPanel.current?.doc.uri.toString() === doc.uri.toString()) {
      await MapPanel.current.update(doc)
    }
  }

  async update(doc: vscode.TextDocument): Promise<void> {
    this.doc = doc
    const uri = doc.uri.toString()

    // The sidecar is read once per document and then owned in memory, so a
    // drag in progress is never clobbered by re-reading a stale file.
    if (this.sidecarFor !== uri) {
      this.sidecar = await readSidecar(doc.uri.fsPath)
      this.sidecarFor = uri
      this.pinsSent = false
    }

    const config = vscode.workspace.getConfiguration('daad')
    const target = targetFrom(
      this.sidecar.buildTarget,
      config.get<string>('buildTarget'),
    )
    this.store.setOptions(uri, {
      target,
      language: config.get<string>('language') ?? null,
    })

    const parsed = await this.store.getModel(uri, doc.getText())
    const lastGood = this.store.getLastGood(uri)
    const fresh = lastGood ?? parsed
    // True only when the current parse is broken and we are showing an
    // older, clean model instead - not merely because a last-good model
    // exists (a clean parse's lastGood is the same object as parsed). The
    // webview needs this to tint stale geometry per spec 7.7: the mechanism
    // that retains old geometry on a broken parse is worthless if the
    // author cannot tell they are looking at it.
    const isLastGoodFallback = fresh !== parsed

    const projection = project(fresh, this.sidecar.directions)

    // Map warnings respect the same per-rule toggles as editor diagnostics.
    const diagnosticsConfig = vscode.workspace.getConfiguration('daad.diagnostics')
    projection.warnings = projection.warnings.filter((w) =>
      diagnosticsConfig.get<boolean>(w.code, true),
    )

    if (config.get<boolean>('map.ghostInactiveTargets', true) === false) {
      projection.nodes = projection.nodes.filter((n) => n.active)
    }

    // pins accompany only the first projection after a webview (re)load;
    // sending them on every update would reset the sticky view state.
    const includePins = !this.pinsSent
    void this.panel.webview.postMessage({
      type: 'projection',
      projection,
      stale: isLastGoodFallback,
      ...(includePins ? { pins: this.sidecar.positions } : {}),
    })
    if (includePins) this.pinsSent = true

    void this.panel.webview.postMessage({
      type: 'options',
      showPotentialObjects: config.get<boolean>('map.showPotentialObjects') ?? false,
    })
  }

  private async onMessage(m: Incoming): Promise<void> {
    if (m.type === 'ready') {
      // The webview starts empty, so the next update must carry the pins.
      this.pinsSent = false
      await this.update(this.doc)
      return
    }
    if (m.type === 'refresh') {
      await this.update(this.doc)
      return
    }
    if (m.type === 'reveal') {
      const editor = await vscode.window.showTextDocument(this.doc, {
        viewColumn: vscode.ViewColumn.One,
        preserveFocus: true,
      })
      const pos = new vscode.Position(m.line, 0)
      editor.revealRange(
        new vscode.Range(pos, pos),
        vscode.TextEditorRevealType.InCenterIfOutsideViewport,
      )
      editor.selection = new vscode.Selection(pos, pos)
      return
    }
    if (m.type === 'pin') {
      this.sidecar.positions = m.positions
      this.scheduleSave()
      return
    }
    if (m.type === 'setTarget') {
      this.sidecar.buildTarget = m.target
      this.scheduleSave()
      await this.update(this.doc)
    }
  }

  /**
   * Dragging emits a pin per pointermove, so writes are coalesced behind a
   * timer. The path and sidecar are captured now rather than read from
   * `this.doc` / `this.sidecar` when the timer fires: `show()` reuses the
   * same panel instance across documents, so those fields can be
   * reassigned to a different document before this timer goes off. Reading
   * them lazily would silently write the new document's data to the old
   * document's sidecar file.
   */
  private scheduleSave(): void {
    const path = this.doc.uri.fsPath

    // A pending snapshot for a different document (the panel was just
    // retargeted) is not superseded by this one - it belongs to a file
    // that will never be revisited by this timer, so it must be written
    // now rather than silently dropped when pendingSave is overwritten
    // below. A pending snapshot for the *same* document is genuine
    // per-pointermove coalescing and must not be flushed early.
    if (this.pendingSave !== undefined && this.pendingSave.path !== path) {
      this.flushPendingSave()
    }

    if (this.saveTimer !== undefined) clearTimeout(this.saveTimer)
    this.pendingSave = {
      path,
      sidecar: {
        ...this.sidecar,
        directions: { ...this.sidecar.directions },
        positions: { ...this.sidecar.positions },
      },
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined
      this.flushPendingSave()
    }, 500)
  }

  /** Writes whatever was captured by the most recent scheduleSave, if any. */
  private flushPendingSave(): void {
    if (this.pendingSave === undefined) return
    const { path, sidecar } = this.pendingSave
    this.pendingSave = undefined
    void writeSidecar(path, sidecar)
  }

  private html(): string {
    const webview = this.panel.webview
    const nonce = Array.from({ length: 32 }, () =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[
        Math.floor(Math.random() * 62)
      ],
    ).join('')

    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview.js'),
    )
    const style = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'src', 'webview', 'style.css'),
    )

    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource}`,
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ')

    const template = readFileSync(
      vscode.Uri.joinPath(this.context.extensionUri, 'media', 'toolbar.html').fsPath,
      'utf8',
    )

    return template
      .replace('__CSP__', csp)
      .replace('__STYLE__', style.toString())
      .replace('__SCRIPT__', script.toString())
      .replace(/__NONCE__/g, nonce)
  }

  dispose(): void {
    MapPanel.current = undefined
    if (this.saveTimer !== undefined) {
      clearTimeout(this.saveTimer)
      this.saveTimer = undefined
    }
    this.flushPendingSave()
    for (const d of this.disposables) d.dispose()
    this.panel.dispose()
  }
}
