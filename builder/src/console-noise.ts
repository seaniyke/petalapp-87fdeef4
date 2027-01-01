/** What a finished page prints or requests that is not the product's fault. Pure: no browser here. */
const IGNORED_CONSOLE = [
  /favicon/i,
  /download the react devtools/i,
  /\[vite\]/i,
  /sourcemap/i,
  /was preloaded using link preload but not used/i,
  /third-party cookie/i,
  /googletagmanager|analytics|hotjar|sentry/i,
  /track-runtime-error/i,
  /petal:runtime/i,
  /blocked by CORS policy.*buildwithpetal\.com\/api\/public\/track-runtime-error/i,
  /^\s*$/,
];

/** Requests that are not the product's: icons, analytics and the crash report a built site sends. */
export const IGNORED_URL = /favicon|analytics|gtag|hotjar|sentry|track-runtime-error|\.map$/i;
/** A console line, or the address it came from, that is not the product's fault. The browser's "Failed to load resource" names no address in its words. */
export function isNoiseFrom(text: string, from: string | undefined): boolean {
  return isNoise(text) || Boolean(from && IGNORED_URL.test(from));
}

export function isNoise(text: string): boolean {
  return IGNORED_CONSOLE.some((re) => re.test(text));
}
