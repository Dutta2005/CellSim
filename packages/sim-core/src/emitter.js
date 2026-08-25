/**
 * Minimal synchronous event emitter.
 *
 * Hand-rolled rather than using node:events so the simulation core stays
 * isomorphic — the React app imports these exact modules and runs them in the
 * browser with no polyfills or bundler shims.
 */

export class Emitter {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
  }

  /**
   * Subscribe. Returns an unsubscribe function, which is what React effects
   * want to hand back as their cleanup.
   * @param {string} event
   * @param {Function} handler
   */
  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.off(event, handler);
  }

  /**
   * @param {string} event
   * @param {Function} handler
   */
  off(event, handler) {
    this.listeners.get(event)?.delete(handler);
  }

  /**
   * @param {string} event
   * @param {unknown} payload
   */
  emit(event, payload) {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    // Iterate a copy so a handler that unsubscribes mid-dispatch is safe.
    for (const handler of [...handlers]) handler(payload);
  }

  removeAllListeners() {
    this.listeners.clear();
  }
}
