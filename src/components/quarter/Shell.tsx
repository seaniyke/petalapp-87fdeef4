import { Link } from "@tanstack/react-router";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useQuarterConsole } from "./use-console";

type Scope = { partner?: string };

/** Slides one highlight behind whichever child is marked `data-on="true"`. */
export function useSlider<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = () => {
      const on = box.querySelector<HTMLElement>("[data-on='true']");
      box.style.setProperty("--w", `${on?.offsetWidth ?? 0}px`);
      box.style.setProperty("--h", `${on?.offsetHeight ?? 0}px`);
      box.style.setProperty("--x", `${on?.offsetLeft ?? 0}px`);
      box.style.setProperty("--y", `${on?.offsetTop ?? 0}px`);
    };
    place();
    // A row too long for a phone scrolls sideways: the chosen one is brought into view.
    const row = box.querySelector<HTMLElement>("[data-on='true']");
    if (row && box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, row.offsetLeft - (box.clientWidth - row.offsetWidth) / 2);
    const watch = new ResizeObserver(place);
    watch.observe(box);
    return () => watch.disconnect();
  }, [key]);
  return ref;
}

/** The name of a screen and, at most, one short line under it. */
export function PageHead({ title, sub, children }: { title: string; sub?: string | undefined; children?: ReactNode }) {
  return (
    <header className="qd-head">
      <div className="min-w-0">
        <h1>{title}</h1>
        {sub ? <p>{sub}</p> : null}
      </div>
      {children}
    </header>
  );
}

export type MoneyTab = "earnings" | "payments" | "connect" | "cashout" | "credit" | "invoices" | "cards" | "rewards";
/** Everything about money sits behind one name: what was earned, each payment, cashing out, credits and Quarter's invoices. */
export function MoneyTabs({ scope, on }: { scope: Scope; on: MoneyTab }) {
  const ref = useSlider<HTMLElement>(on);
  // A business whose cards spend from a company float gets a place for that float; nobody else sees it.
  const float = useQuarterConsole().data?.partner?.card_float === true;
  const mark = (id: MoneyTab) => ({ "data-on": on === id, ...(on === id ? { "aria-current": "page" as const } : {}) });
  return (
    <nav aria-label="Money" className="qd-seg" ref={ref}>
      {float ? <Link to="/dashboard/cards" search={scope} {...mark("cards")}>Cards</Link> : null}
      <Link to="/dashboard/earnings" search={scope} {...mark("earnings")}>Earnings</Link>
      <Link to="/dashboard/payments" search={scope} {...mark("payments")}>Payments</Link>
      <Link to="/dashboard/connect" search={scope} {...mark("connect")}>Get paid</Link>
      <Link to="/dashboard/rewards" search={scope} {...mark("rewards")}>Rewards</Link>
      <Link to="/dashboard/cashout" search={scope} {...mark("cashout")}>Cash out</Link>
      <Link to="/dashboard/credit" search={scope} {...mark("credit")}>Credits</Link>
      <Link to="/dashboard/invoices" search={scope} {...mark("invoices")}>Invoices</Link>
    </nav>
  );
}

/** A business whose customers save in thrift groups sees those groups beside its customers; nobody else gets the tabs. */
export function CustomerTabs({ scope, on }: { scope: Scope; on: "customers" | "groups" | "savings" | "abroad" }) {
  const ref = useSlider<HTMLElement>(on);
  const partner = useQuarterConsole().data?.partner;
  const thrift = partner?.thrift === true, remit = partner?.remit === true, savings = partner?.savings === true || partner?.akawo === true;
  if (!thrift && !remit && !savings) return null;
  const mark = (id: "customers" | "groups" | "savings" | "abroad") => ({ "data-on": on === id, ...(on === id ? { "aria-current": "page" as const } : {}) });
  return (
    <nav aria-label="Customers" className="qd-seg" ref={ref}>
      <Link to="/dashboard/customers" search={scope} {...mark("customers")}>People</Link>
      {thrift ? <Link to="/dashboard/groups" search={scope} {...mark("groups")}>Groups</Link> : null}
      {savings ? <Link to="/dashboard/savings" search={scope} {...mark("savings")}>{partner?.akawo === true && partner?.savings !== true ? "Cards" : "Savings"}</Link> : null}
      {remit ? <Link to="/dashboard/abroad" search={scope} {...mark("abroad")}>Abroad</Link> : null}
    </nav>
  );
}

export const SETUP_TABS = ["brand", "services", "prices", "team", "account"] as const;
export type SetupTab = (typeof SETUP_TABS)[number];
export const isSetupTab = (v: unknown): v is SetupTab => typeof v === "string" && (SETUP_TABS as readonly string[]).includes(v);
/**
 * Everything a business sets up sits behind one name: its look, what customers get, prices, people, where the
 * product lives and its own account. A business adding Quarter to its own product meets Connect first.
 */
export function SetupTabs({ scope, on }: { scope: Scope; on: SetupTab | "connect" }) {
  const ref = useSlider<HTMLElement>(on);
  const embed = useQuarterConsole().data?.partner?.path === "embed";
  const mark = (id: SetupTab | "connect") => ({ "data-on": on === id, ...(on === id ? { "aria-current": "page" as const } : {}) });
  const brand = <Link key="brand" to="/dashboard/settings" search={scope} {...mark("brand")}>Brand</Link>;
  const connect = <Link key="connect" to="/dashboard/install" search={scope} {...mark("connect")}>{embed ? "Connect" : "Domain"}</Link>;
  const middle = [
    <Link key="services" to="/dashboard/settings" search={{ ...scope, tab: "services" }} {...mark("services")}>Services</Link>,
    <Link key="prices" to="/dashboard/settings" search={{ ...scope, tab: "prices" }} {...mark("prices")}>Prices</Link>,
    <Link key="team" to="/dashboard/settings" search={{ ...scope, tab: "team" }} {...mark("team")}>Team</Link>,
  ];
  return (
    <nav aria-label="Set up" className="qd-seg" ref={ref}>
      {embed ? [connect, ...middle, brand] : [brand, ...middle, connect]}
      <Link to="/dashboard/settings" search={{ ...scope, tab: "account" }} {...mark("account")}>Account</Link>
    </nav>
  );
}

/** The platform owner's areas: the businesses on Quarter, Quarter's own prices and the customer limits. */
export function OwnerTabs({ scope, on }: { scope: Scope; on: "businesses" | "prices" | "limits" }) {
  const ref = useSlider<HTMLElement>(on);
  const mark = (id: "businesses" | "prices" | "limits") => ({ "data-on": on === id, ...(on === id ? { "aria-current": "page" as const } : {}) });
  return (
    <nav aria-label="Owner tools" className="qd-seg" ref={ref}>
      <Link to="/dashboard/businesses" search={scope} {...mark("businesses")}>Businesses</Link>
      <Link to="/dashboard/prices" search={scope} {...mark("prices")}>Prices</Link>
      <Link to="/dashboard/limits" search={scope} {...mark("limits")}>Limits</Link>
    </nav>
  );
}

/** A row of choices where one is picked, such as which customers or conversations to show. */
export function Choices<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: readonly { id: T; label: string }[]; onPick: (id: T) => void }) {
  const ref = useSlider<HTMLDivElement>(String(value));
  return (
    <div role="group" aria-label={label} className="qd-seg" ref={ref}>
      {options.map((o) => <button key={String(o.id)} type="button" aria-pressed={value === o.id} data-on={value === o.id} onClick={() => onPick(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** A quiet line for a list with nothing in it. */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="qd-empty">
      <p>{title}</p>
      {children ? <span>{children}</span> : null}
    </div>
  );
}
