import { analyze } from '../core/analyze'
import type { AdventureModel, AnalyzeOptions } from '../core/model'

interface Entry {
  text: string
  optionsKey: string
  model: AdventureModel
  lastGood: AdventureModel | undefined
}

type Listener = (uri: string, model: AdventureModel) => void

const keyOf = (o: AnalyzeOptions) => `${o.target ?? ''}|${o.language ?? ''}`

export class DocumentStore {
  private entries = new Map<string, Entry>()
  private options = new Map<string, AnalyzeOptions>()
  private listeners = new Set<Listener>()

  /**
   * Async by contract even though it resolves synchronously. Keeping the
   * boundary async means a later move to a Worker or a language server
   * does not touch any call site.
   */
  async getModel(uri: string, text: string): Promise<AdventureModel> {
    const options = this.options.get(uri) ?? {}
    const optionsKey = keyOf(options)
    const cached = this.entries.get(uri)
    if (cached !== undefined && cached.text === text && cached.optionsKey === optionsKey) {
      return cached.model
    }

    const model = analyze(text, options)
    const clean = model.problems.every((p) => p.blocksModel !== true)
    const lastGood = clean ? model : cached?.lastGood

    this.entries.set(uri, { text, optionsKey, model, lastGood })
    for (const l of this.listeners) {
      try {
        l(uri, model)
      } catch (err) {
        console.error(`DocumentStore listener failed for ${uri}:`, err)
      }
    }
    return model
  }

  getCached(uri: string): AdventureModel | undefined {
    return this.entries.get(uri)?.model
  }

  /**
   * The most recent model that parsed without errors. The map renders from
   * this so a half-typed symbol dims an edge rather than deleting a room.
   */
  getLastGood(uri: string): AdventureModel | undefined {
    return this.entries.get(uri)?.lastGood
  }

  setOptions(uri: string, options: AnalyzeOptions): void {
    this.options.set(uri, options)
  }

  getOptions(uri: string): AnalyzeOptions {
    return this.options.get(uri) ?? {}
  }

  onModel(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  invalidate(uri: string): void {
    this.entries.delete(uri)
  }

  dispose(): void {
    this.entries.clear()
    this.options.clear()
    this.listeners.clear()
  }
}
