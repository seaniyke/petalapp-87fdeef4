/**
 * The part of an address some domain providers want as a record's name, because they add the domain themselves:
 * "banking" for banking.getmonex.app. Nothing when the address has no such part.
 */
// Country names sold three parts deep ("name.com.ng", "name.co.uk"): the name itself is the last three parts.
const SECOND_LEVEL = /\.(com|co|org|net|gov|edu|ac|sch|name|mobi|ltd|plc|ngo|i)\.[a-z]{2}$/;
export function recordName(host: string | null | undefined): string | null {
  const h = (host ?? "").toLowerCase();
  const parts = h.split(".").filter(Boolean), root = SECOND_LEVEL.test(h) ? 3 : 2;
  return parts.length > root ? parts.slice(0, -root).join(".") : null;
}

export type DomainRecord = { host: string; type: "CNAME" | "ALIAS"; short: string; root: boolean };
/**
 * The record a domain provider needs for one address. A name with nothing in front of it ("yourbusiness.com")
 * cannot take a CNAME at most providers, so it is asked for as an ALIAS (also called ANAME or CNAME flattening).
 */
export function domainRecord(host: string): DomainRecord {
  const short = recordName(host);
  return short ? { host, type: "CNAME", short, root: false } : { host, type: "ALIAS", short: "@", root: true };
}
