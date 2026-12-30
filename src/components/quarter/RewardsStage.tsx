import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "@tanstack/react-router";

const STORIES = {
  cashback: ["A customer makes a payment", "Your rules decide the cashback", "Their reward is ready after your hold", "They move it to their balance"],
  referral: ["A customer shares their invite", "Their friend verifies and pays", "Both earn the rewards you chose", "The inviter can keep earning as their friend pays"],
} as const;

/** An interactive explanation, not a payment or a fabricated customer account. */
export function RewardsStage({ link = false }: { link?: boolean }) {
  const [kind, setKind] = useState<keyof typeof STORIES>("cashback");
  const [step, setStep] = useState(0);
  const story = STORIES[kind];
  return <section className="q-band q-paper" id="rewards">
    <div className="q-wrap">
      <div className="q-detail-heading"><h2>Give a little back.<br/>Bring customers closer.</h2><p className="q-lead">Cashback for their own payments. Rewards for friends they bring. One pool you fund and control.</p></div>
      <div className="q-reward-story" aria-label="How Rewards works">
        <div className="q-reward-choices" role="group" aria-label="Reward type">{(["cashback", "referral"] as const).map(k => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setStep(0); }}>{k === "cashback" ? "Cashback" : "Referrals"}</button>)}</div>
        <div className="q-reward-moment" key={`${kind}:${step}`}><p>How it works · {step + 1} of 4</p><h3 aria-live="polite">{story[step]}</h3><span>Funded by your business. Shaped by your rules.</span></div>
        <div className="q-reward-progress" aria-hidden="true">{story.map((text, i) => <i key={text} data-on={i <= step}/>)}</div>
        <button type="button" className="q-button q-button-ink" onClick={() => setStep((step + 1) % story.length)}>{step === 3 ? "See it again" : "Next step"}<ArrowUpRight size={18} aria-hidden="true"/></button>
      </div>
      {link && <div className="q-prod-actions"><Link to="/solutions/rewards" className="q-button q-button-ink">Explore Rewards<ArrowUpRight size={18}/></Link></div>}
    </div>
  </section>;
}