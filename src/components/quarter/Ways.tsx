import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";

/** The two ways in, told the way a person would say them. The pictures are examples, not real businesses. */
const WAYS = [
  {
    tab: "Your own fintech",
    title: "Say it. See it working.",
    text: "A neobank, a crypto app or something entirely yours. Describe the outcome. Get help shaping it, with banking and customer support connected.",
  },
  {
    tab: "Your existing app",
    title: "Keep your product. Add the money.",
    text: "Keep the experience you love. Add accounts, cards, crypto or payments where they belong. Use our ready made bank or connect your own design.",
  },
] as const;


/** One section for both ways in. The picture builds itself when it comes into view and again on each switch. */
export function Ways({ preview }: { preview: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) { setLive(true); observer.disconnect(); } }, { threshold: .3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const way = WAYS[at] ?? WAYS[0];
  return <div className="q-way">
    <div className="q-way-copy">
      <div className="q-segment" role="group" aria-label="Where you are today">{WAYS.map((x, i) => <button key={x.tab} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{x.tab}</button>)}</div>
      <div className="q-way-text" key={at}>
        <h3>{way.title}</h3>
        <p>{way.text}</p>
        {at === 0
          ? <Link to="/dashboard" className="q-button q-button-ink">Start building <ArrowUpRight size={20}/></Link>
          : <a href="#prompt" className="q-button q-button-ink">Get the prompt <ArrowRight size={20}/></a>}
      </div>
    </div>
    <div className="q-way-stage" ref={stage} data-live={live}>
      <div className="q-way-preview" key={at}>{preview}</div>
    </div>
  </div>;
}
