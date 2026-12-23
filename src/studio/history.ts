const LIMIT = 200

/** Undo and redo over immutable states. */
export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private group: string | null = null

  constructor(public present: T) {}

  /**
   * Applies an edit. Successive edits with the same `group` (a drag, a fader move) count as one
   * step, and each one restarts from the state before the gesture: pass absolute changes.
   */
  apply(edit: (state: T) => T, group: string | null = null): T {
    const continuing = group !== null && group === this.group && this.past.length > 0
    const base = continuing ? this.past[this.past.length - 1] : this.present
    const next = edit(base)
    if (!continuing) {
      if (next === base) return base
      this.past.push(base)
      if (this.past.length > LIMIT) this.past.shift()
    }
    this.group = group
    this.future = []
    this.present = next
    return next
  }

  /** Call at the end of a gesture so that the next one is a separate step. */
  endGroup() {
    this.group = null
  }

  undo(): T {
    return this.step(this.past, this.future)
  }

  redo(): T {
    return this.step(this.future, this.past)
  }

  get canUndo() {
    return this.past.length > 0
  }

  get canRedo() {
    return this.future.length > 0
  }

  private step(from: T[], to: T[]): T {
    this.group = null
    const state = from.pop()
    if (state === undefined) return this.present
    to.push(this.present)
    this.present = state
    return state
  }
}
