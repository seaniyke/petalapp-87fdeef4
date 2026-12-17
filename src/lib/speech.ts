/** The browser's own speech-to-text, where it has one. Call only in the browser. */
export type Listener = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};

export function speechListener(): (new () => Listener) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w["SpeechRecognition"] ?? w["webkitSpeechRecognition"] ?? null) as (new () => Listener) | null;
}

/** Everything heard so far, as one line. */
export function heardText(e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }): string {
  let said = "";
  for (let i = 0; i < e.results.length; i += 1) said += String(e.results[i]?.[0]?.transcript ?? "");
  return said;
}
