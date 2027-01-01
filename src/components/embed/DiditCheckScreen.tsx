import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DIDIT_ORIGIN, diditEmbedUrl, diditLayoutHeight, diditMessage } from "@/lib/didit-embed";

export type DiditBrand = { color: string | null; on_color: string | null; logo: string | null } | null;

/**
 * Didit's own check, kept inside Quarter's branded page. Completion is only a UI hint: the server still
 * re-reads the provider's decision before a customer level changes.
 */
export function DiditCheckScreen({ url, partner, brand, onComplete, onCancel, overlay = false }: {
  url: string;
  partner: string | null;
  brand: DiditBrand;
  onComplete: () => void;
  onCancel: () => void;
  /** Cover a customer account instead of replacing the whole standalone page. */
  overlay?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(700);
  const src = diditEmbedUrl(url);
  const name = partner ?? "the business";
  const color = brand?.color ?? null;
  const style = (color ? { "--primary": color, "--primary-foreground": brand?.on_color ?? "#111111", "--ring": color } : {}) as CSSProperties;

  useEffect(() => {
    if (!src) return;
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      // A same-origin callback can be loaded inside the frame on a phone. It only says to look again.
      if (event.origin === window.location.origin && (event.data as { type?: unknown } | null)?.type === "quarter:identity-returned") {
        onComplete();
        return;
      }
      if (event.origin !== DIDIT_ORIGIN) return;
      const message = diditMessage(event.data);
      if (!message) return;
      if (message.type === "didit:layout") {
        const next = diditLayoutHeight(message);
        if (next !== null) setHeight(next);
      } else if (message.type === "didit:completed") {
        onComplete();
      } else if (message.type === "didit:cancelled" || message.type === "didit:close_request") {
        onCancel();
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [src, onComplete, onCancel]);

  return (
    <main
      style={style}
      className={overlay ? "fixed inset-0 z-[90] bg-background" : "min-h-dvh bg-background"}
      role={overlay ? "dialog" : undefined}
      aria-modal={overlay ? true : undefined}
      aria-label={overlay ? `${name} identity check` : undefined}
    >
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col">
        <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {brand?.logo ? <img src={brand.logo} alt="" className="h-9 w-9 shrink-0 rounded-lg object-contain" /> : null}
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-foreground">{name}</p>
              <p className="text-[12px] text-muted-foreground">Secure identity check</p>
            </div>
          </div>
          <button type="button" onClick={onCancel} className="qb-press h-9 shrink-0 rounded-lg border border-border bg-background px-3 text-[13px] font-semibold text-foreground">Cancel</button>
        </header>
        <div className="min-h-0 flex-1">
          {src ? (
            <iframe
              ref={frame}
              title={`${name} identity check`}
              src={src}
              allow="camera; microphone; geolocation; clipboard-write; fullscreen; autoplay; encrypted-media; digital-credentials-get"
              className="block h-[calc(100dvh-8rem)] w-full border-0 sm:mx-auto sm:h-(--didit-height) sm:max-h-[90dvh] sm:max-w-[500px] sm:rounded-2xl lg:h-[660px] lg:max-w-[960px]"
              style={{ "--didit-height": `${height}px` } as CSSProperties}
            />
          ) : <p role="alert" className="mx-auto max-w-md px-6 py-12 text-center text-[15px] text-foreground">This check could not be opened. Go back and start again.</p>}
        </div>
        <p className="py-3 text-center text-[11px] font-medium text-muted-foreground"><span className="rounded-md border border-border px-2 py-1">Powered by Quarter</span></p>
      </div>
    </main>
  );
}
