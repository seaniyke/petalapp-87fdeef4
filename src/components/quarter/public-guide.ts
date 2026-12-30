import { useNavigate } from "@tanstack/react-router";
import { LANDING_TARGETS, QUARTER_AGENT } from "@/lib/guide-bridge";
import { useGuideBridge, type First } from "@/lib/use-guide-bridge";
import { useAssistant } from "@/lib/custard-widget";

/** The parts of the front page the receptionist may bring into view, by the name it asks with. */
export const PARTS: Record<string, string> = { ways: "for", paid: "paid", tour: "tour", cards: "cards", crypto: "crypto", prompt: "prompt" };
/** The public pages it may open. */
const PAGES: Record<string, "/launch" | "/build" | "/embed-services"> = { launch: "/launch", build: "/build", embed: "/embed-services" };

/** Opens a public page or sign-up for the receptionist. Null when the request is about a part of the front page. */
export function usePublicPlaces() {
  const navigate = useNavigate();
  return async (target: string): Promise<First | null> => {
    const shown: First = { stage: "shown", figures: { screen: target } };
    if (target === "dashboard" || target === "signup") { await navigate({ to: "/dashboard" }); return shown; }
    const page = PAGES[target];
    if (page) { await navigate({ to: page }); return shown; }
    return null;
  };
}

/** Quarter's receptionist on every public page: Custard AI's chat with its own floating button. */
export function useReceptionist() { useAssistant(QUARTER_AGENT, { button: true }); }

/**
 * The receptionist's requests on a public page other than the front page: it opens a page or sign-up, and a part
 * of the front page by going there.
 */
export function usePublicGuide() {
  const navigate = useNavigate(), place = usePublicPlaces();
  useGuideBridge({
    surface: "landing", on: true, tools: ["quarter_navigate"],
    state: { environment: "live", screen: "public_page", available_routes: [...LANDING_TARGETS] },
    run: async (req) => {
      if (req.tool !== "quarter_navigate") return { stage: "rejected", reason: "unavailable" };
      const target = String(req.params["target"] ?? "");
      const went = await place(target);
      if (went) return went;
      const part = PARTS[target];
      if (target !== "hero" && !part) return { stage: "rejected", reason: "unavailable" };
      await navigate({ to: "/quarter", ...(part ? { hash: part } : {}) });
      return { stage: "shown", figures: { screen: target } };
    },
  });
}
