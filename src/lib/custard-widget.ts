import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { assistantAllowedHere } from "./custard.functions";

const SRC = "https://custardai.dev/widget.js";
const AGENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Api = { open?: () => void; status?: () => { error?: string | null } };
type Page = Window & { CustardWidget?: Api; __quarterAssistant?: string };

/** The screens that have their own way in to the assistant, or none: its floating button stays off them. */
const NO_BUTTON = "/dashboard,/auth,/bank,/embed,/pay,/admin,/confirm-email,/reset-password";

/**
 * Loads Custard AI's assistant for this page, once, with its own floating button hidden unless `button` asks for it:
 * Quarter's own buttons open it. It is loaded only on an address Custard AI allows its chat on; anywhere else its chat would be a broken
 * box. `ready` is false until the script has loaded, and stays false when it could not, so the page keeps its
 * built-in helper. A page load keeps the first assistant it was given.
 */
export function useAssistant(agent: string | null | undefined, opts: { /** Shows the assistant's own floating button: the public pages, where nothing else opens it. */ button?: boolean } = {}) {
  const button = opts.button === true;
  const [ready, setReady] = useState(false);
  const allowed = useServerFn(assistantAllowedHere);
  useEffect(() => {
    setReady(false);
    const tag = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    // The script decides once, when it loads, whether it draws its own button, and a screen it keeps its button
    // off cannot open the chat either. So a screen reached without a fresh load from one of the other kind (a
    // public page to the dashboard, or back) loads afresh, once: the script is gone after it.
    if (tag && Boolean(tag.dataset["hideOn"]) !== button) { window.location.reload(); return; }
    if (!agent || !AGENT.test(agent)) return;
    let live = true;
    const page = window as Page;
    const loaded = () => { if (live) setReady(true); };
    if (tag) {
      // Already added on this page load, by this screen or the one before it.
      if (page.__quarterAssistant !== agent) return;
      if (tag.dataset["loaded"] === "true") setReady(true); else tag.addEventListener("load", loaded);
      return () => { live = false; tag.removeEventListener("load", loaded); };
    }
    allowed({ data: { agent } }).then((r) => {
      if (!live || !r.allowed || document.querySelector(`script[src="${SRC}"]`)) return;
      page.__quarterAssistant = agent;
      const s = document.createElement("script");
      s.src = SRC; s.async = true;
      s.dataset["agent"] = agent;
      if (button) s.dataset["hideOn"] = NO_BUTTON; else s.dataset["launcher"] = "false";
      s.addEventListener("load", () => { s.dataset["loaded"] = "true"; window.dispatchEvent(new Event("quarter:assistant_ready")); });
      s.addEventListener("load", loaded);
      document.body.appendChild(s);
    }, () => undefined);
    return () => { live = false; };
  }, [agent, allowed, button]);
  /** Opens the assistant's chat and voice. False when it is not there, so the caller can fall back. */
  const open = useCallback((): boolean => {
    const api = (window as Page).CustardWidget;
    if (!ready || !api?.open || api.status?.().error) return false;
    api.open();
    return true;
  }, [ready]);
  return { ready, open };
}
