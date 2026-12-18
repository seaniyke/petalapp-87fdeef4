/**
 * Gives a courtesy step (an email after a payment or a change) a time limit: past it, the caller gets `fallback`
 * and moves on. A step that fails, before or after the limit, also counts as `fallback`.
 */
export const within = <T,>(work: Promise<T>, fallback: T, ms = 6000): Promise<T> =>
  Promise.race([work.catch(() => fallback), new Promise<T>((done) => setTimeout(() => done(fallback), ms))]);
