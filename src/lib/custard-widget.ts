import { useCallback, useEffect, useState } from "react";

const SRC = "https://custardai.dev/widget.js";
const AGENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Api = { open?: () => void; status?: () => { error?: string | null } };
type Page = Window & { CustardWidget?: Api; __quarterAssistant?: string };

/**
 * Loads Custard AI's assistant for this page, once, with its own floating button hidden: Quarter's own buttons
 * open it. `ready` is false until the script has loaded, and stays false when it could not, so the page keeps
 * its built-in helper. A page load keeps the first assistant it was given.
 */
export function useAssistant(agent: string | null | undefined) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    if (!agent || !AGENT.test(agent)) return;
    const page = window as Page;
    const tag = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (tag) { if (page.__quarterAssistant === agent && tag.dataset["loaded"] === "true") setReady(true); return; }
    page.__quarterAssistant = agent;
    const s = document.createElement("script");
    s.src = SRC; s.async = true;
    s.dataset["agent"] = agent;
    s.dataset["launcher"] = "false";
    s.onload = () => { s.dataset["loaded"] = "true"; setReady(true); window.dispatchEvent(new Event("quarter:assistant_ready")); };
    document.body.appendChild(s);
  }, [agent]);
  /** Opens the assistant's chat and voice. False when it is not there, so the caller can fall back. */
  const open = useCallback((): boolean => {
    const api = (window as Page).CustardWidget;
    if (!ready || !api?.open || api.status?.().error) return false;
    api.open();
    return true;
  }, [ready]);
  return { ready, open };
}
