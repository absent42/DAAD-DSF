import * as vscode from 'vscode'
import type { DocumentStore } from './documentStore'
import { toVsRange, toVsSeverity } from './convert'
import {
  tokenAt, hoverFor, definitionFor, referencesFor, outlineFor,
} from '../core/queries'
import type { OutlineItem } from '../core/queries'
import {
  computeSemanticTokens, TOKEN_TYPES, TOKEN_MODIFIERS,
} from '../core/semanticTokens'
import { DRC_CODES } from '../core/diagnostics'

export const SELECTOR: vscode.DocumentSelector = { language: 'daad-dsf' }

export const legend = new vscode.SemanticTokensLegend(
  [...TOKEN_TYPES],
  [...TOKEN_MODIFIERS],
)

export function registerProviders(
  context: vscode.ExtensionContext,
  store: DocumentStore,
): vscode.DiagnosticCollection {
  const diagnostics = vscode.languages.createDiagnosticCollection('daad-dsf')
  context.subscriptions.push(diagnostics)

  const modelFor = (doc: vscode.TextDocument) =>
    store.getModel(doc.uri.toString(), doc.getText())

  context.subscriptions.push(
    vscode.languages.registerHoverProvider(SELECTOR, {
      async provideHover(doc, position) {
        const model = await modelFor(doc)
        const token = tokenAt(doc.getText(), position)
        if (token === undefined) return undefined
        const text = hoverFor(model, token)
        if (text === undefined) return undefined
        return new vscode.Hover(
          new vscode.MarkdownString(text),
          toVsRange(token.range),
        )
      },
    }),

    vscode.languages.registerDefinitionProvider(SELECTOR, {
      async provideDefinition(doc, position) {
        const model = await modelFor(doc)
        const token = tokenAt(doc.getText(), position)
        if (token === undefined) return undefined
        const target = definitionFor(model, token)
        return target === undefined
          ? undefined
          : new vscode.Location(doc.uri, toVsRange(target))
      },
    }),

    vscode.languages.registerReferenceProvider(SELECTOR, {
      async provideReferences(doc, position) {
        const model = await modelFor(doc)
        const token = tokenAt(doc.getText(), position)
        if (token === undefined) return []
        return referencesFor(model, token).map(
          (r) => new vscode.Location(doc.uri, toVsRange(r)),
        )
      },
    }),

    vscode.languages.registerDocumentSymbolProvider(SELECTOR, {
      async provideDocumentSymbols(doc) {
        const model = await modelFor(doc)
        const build = (item: OutlineItem): vscode.DocumentSymbol => {
          const symbol = new vscode.DocumentSymbol(
            item.label,
            item.detail,
            vscode.SymbolKind.Namespace,
            toVsRange(item.range),
            toVsRange(item.range),
          )
          symbol.children = item.children.map(build)
          return symbol
        }
        return outlineFor(model).map(build)
      },
    }),

    vscode.languages.registerDocumentSemanticTokensProvider(
      SELECTOR,
      {
        async provideDocumentSemanticTokens(doc) {
          const model = await modelFor(doc)
          const builder = new vscode.SemanticTokensBuilder(legend)
          for (const t of computeSemanticTokens(model)) {
            builder.push(t.line, t.start, t.length, t.typeIndex, t.modifierBits)
          }
          return builder.build()
        },
      },
      legend,
    ),
  )

  return diagnostics
}

export async function refreshDiagnostics(
  store: DocumentStore,
  collection: vscode.DiagnosticCollection,
  doc: vscode.TextDocument,
): Promise<void> {
  if (doc.languageId !== 'daad-dsf') return
  const model = await store.getModel(doc.uri.toString(), doc.getText())
  const config = vscode.workspace.getConfiguration('daad.diagnostics')
  const drcSeverity = config.get<string>('drcSeverity', 'warning')

  const items = model.problems
    .filter((p) => p.severity === 'error' || config.get<boolean>(p.code, true))
    .map((p) => {
      // Parity findings can be raised to errors without freezing the map:
      // that fallback keys off Problem.blocksModel, not severity, and no
      // parity code sets that flag. The filter above already ran against
      // p.severity as reported by the model, so escalating here cannot let
      // a toggled-off parity code bypass its own setting.
      const severity =
        p.severity === 'warning' && drcSeverity === 'error' && DRC_CODES.includes(p.code)
          ? 'error'
          : p.severity
      const d = new vscode.Diagnostic(
        toVsRange(p.range),
        p.message,
        toVsSeverity(severity),
      )
      d.code = p.code
      d.source = 'daad'
      return d
    })

  collection.set(doc.uri, items)
}
