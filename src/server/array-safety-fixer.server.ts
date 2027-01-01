/**
 * Array-safety autofixer.
 *
 * Root-causes the recurring runtime crash:
 *   `undefined is not an object (evaluating 'e.filter')`
 *
 * The bug: LLM-generated components call `.filter()` / `.map()` / `.length`
 * on a value that is undefined on first render. The two dominant sources
 * are async data (`const { data } = useQuery(...)` → undefined until
 * resolved) and `useState()` without an array initializer.
 *
 * The render-risk linter (R1) already catches optional props but only
 * SOFT-warns. By the time the model gets to autofix the file is already
 * shipped. This module is the deterministic safety net that runs on EVERY
 * generated file set: it locates identifiers that are provably-possibly-
 * undefined and rewrites array-method accesses on them to use `?? []`.
 *
 * Scope is intentionally narrow to avoid false positives:
 *   - useState(<no-arg>) / useState(undefined) / useState(null)
 *   - destructured `data` from useQuery/useSuspenseQuery/useInfiniteQuery
 *   - destructured `data` from supabase result objects (best-effort)
 *
 * Rewrite:
 *   ITEMS.filter(...)  →  (ITEMS ?? []).filter(...)
 *   ITEMS.length       →  (ITEMS ?? []).length
 *
 * NOT rewritten (already safe):
 *   ITEMS?.filter(...)
 *   (ITEMS ?? []).filter(...)
 *   foo.ITEMS.filter(...)   (member access, not the binding we tracked)
 */

import type { ProjectFile } from "@/server/generate.server";

const SCANNABLE = /\.(tsx?|jsx?)$/;

const ARRAY_METHODS = [
  "map",
  "filter",
  "forEach",
  "reduce",
  "reduceRight",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
  "every",
  "includes",
  "indexOf",
  "lastIndexOf",
  "slice",
  "sort",
  "reverse",
  "flat",
  "flatMap",
  "join",
  "concat",
  "length",
];

export interface ArraySafetyFix {
  path: string;
  identifiers: string[];
  rewrites: number;
}

export interface ArraySafetyResult {
  files: ProjectFile[];
  fixes: ArraySafetyFix[];
}

function collectUnsafeIdents(src: string): Set<string> {
  const idents = new Set<string>();

  // 1. useState() / useState(undefined) / useState(null) / useState<T>()
  //    Form: const [X, setX] = useState(...)
  const useStateRe =
    /const\s*\[\s*([A-Za-z_$][\w$]*)\s*,\s*set[A-Z]\w*\s*\]\s*=\s*useState\s*(?:<[^>]*>)?\s*\(\s*(undefined|null)?\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = useStateRe.exec(src))) {
    idents.add(m[1]);
  }

  // 2. useQuery / useSuspenseQuery / useInfiniteQuery — destructured data.
  //    Form: const { data, ... } = useQuery(...)  OR  const { data: alias } = useQuery(...)
  //    Note: useSuspenseQuery's `data` is non-null at runtime, but only
  //    after suspense resolves; components rendered outside <Suspense>
  //    boundaries still crash. Treating it as possibly-undefined is safe.
  const queryRe =
    /const\s*\{\s*([^}]+?)\s*\}\s*=\s*(?:useQuery|useSuspenseQuery|useInfiniteQuery|useLoaderData)\b/g;
  while ((m = queryRe.exec(src))) {
    for (const part of m[1].split(",")) {
      const t = part.trim();
      if (!t) continue;
      const alias = /^data\s*:\s*([A-Za-z_$][\w$]*)/.exec(t);
      if (alias) {
        idents.add(alias[1]);
        continue;
      }
      if (/^data\b/.test(t)) idents.add("data");
    }
  }

  // 3. supabase client query: const { data } = await supabase... .select(...)
  //    Same shape — `data` may be null on error.
  const supabaseRe =
    /const\s*\{\s*([^}]+?)\s*\}\s*=\s*await\s+supabase\b/g;
  while ((m = supabaseRe.exec(src))) {
    for (const part of m[1].split(",")) {
      const t = part.trim();
      const alias = /^data\s*:\s*([A-Za-z_$][\w$]*)/.exec(t);
      if (alias) idents.add(alias[1]);
      else if (/^data\b/.test(t)) idents.add("data");
    }
  }

  // 4. Component prop destructuring WITHOUT a default value. The dominant
  //    landing-page crash source: `function Hero({ features }) { features.map(...) }`.
  //    The parent forgot to pass `features`, child crashes. We rewrite the
  //    body access defensively. Match `function Name({ a, b: c, d = [] }: ...)`
  //    and `const Name = ({ ... }: ...) => ...`. Only flag bindings with NO
  //    `= default` (those already have a default and are safe).
  const propsRe =
    /(?:function\s+[A-Z]\w*\s*\(|const\s+[A-Z]\w*\s*[:=][^=]*?=\s*\(|\(\s*)\{\s*([^}]+?)\s*\}\s*(?::\s*[^)=]+)?\s*\)\s*(?:=>|\{)/g;
  while ((m = propsRe.exec(src))) {
    for (const raw of m[1].split(",")) {
      const part = raw.trim();
      if (!part || part.startsWith("...")) continue;
      // Skip if it has a default value: `name = something`
      if (/=/.test(part)) continue;
      // Strip alias: `data: rows` → use `rows`
      const alias = /^[A-Za-z_$][\w$]*\s*:\s*([A-Za-z_$][\w$]*)/.exec(part);
      const name = alias ? alias[1] : (/^([A-Za-z_$][\w$]*)/.exec(part)?.[1] ?? "");
      if (!name) continue;
      // Don't touch obviously-non-array props
      if (/^(children|className|style|id|key|ref|onClick|on[A-Z])/.test(name)) continue;
      idents.add(name);
    }
  }

  return idents;
}


/**
 * Marks every character that sits inside a string or a comment. A name inside quoted text is a word, not a value:
 * `quarter.ask("thrift.join")` must never become `"(thrift ?? []).join"`. Quoted text ends at its line's end, so
 * an apostrophe in page wording can only make the rest of that line be left alone, never be rewritten.
 */
export function quotedMask(src: string): Uint8Array {
  const mask = new Uint8Array(src.length);
  // Template text is quoted; what sits inside `${ }` is code again. The stack remembers which we are in.
  const stack: Array<"tpl" | number> = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    const top = stack[stack.length - 1];
    if (top === "tpl") {
      if (c === "\\") { mask[i] = 1; if (i + 1 < n) mask[i + 1] = 1; i += 2; continue; }
      if (c === "`") { mask[i] = 1; stack.pop(); i++; continue; }
      if (c === "$" && d === "{") { stack.push(0); i += 2; continue; }
      mask[i] = 1; i++; continue;
    }
    if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") mask[i++] = 1; continue; }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2), stop = end === -1 ? n : end + 2;
      while (i < stop) mask[i++] = 1;
      continue;
    }
    if (c === '"' || c === "'") {
      mask[i++] = 1;
      while (i < n && src[i] !== c && src[i] !== "\n") { if (src[i] === "\\" && i + 1 < n) mask[i++] = 1; mask[i++] = 1; }
      if (i < n && src[i] === c) mask[i++] = 1;
      continue;
    }
    if (c === "`") { mask[i] = 1; stack.push("tpl"); i++; continue; }
    if (typeof top === "number") {
      if (c === "{") stack[stack.length - 1] = top + 1;
      else if (c === "}") { if (top === 0) stack.pop(); else stack[stack.length - 1] = top - 1; }
    }
    i++;
  }
  return mask;
}

function rewriteFile(src: string, idents: Set<string>): { src: string; rewrites: number } {
  if (idents.size === 0) return { src, rewrites: 0 };
  let out = src;
  let rewrites = 0;
  const methodAlt = ARRAY_METHODS.join("|");

  for (const id of idents) {
    // Match `IDENT.method` where IDENT is NOT preceded by a word char,
    // `.`, or `?` (so we skip `obj.IDENT.method`, `IDENT?.method`, and
    // chained calls). Also skip if preceded by `(` directly followed by
    // ` ?? []).` (already wrapped).
    const re = new RegExp(
      `(^|[^\\w.?\\]])${id}\\.(${methodAlt})\\b`,
      "g",
    );
    const quoted = quotedMask(out);
    out = out.replace(re, (match: string, lead: string, method: string, at: number) => {
      // The name itself starts after the lead character; inside quoted text or a comment it is left as written.
      if (quoted[at + lead.length] === 1) return match;
      rewrites++;
      return `${lead}(${id} ?? []).${method}`;
    });
  }

  return { src: out, rewrites };
}

export function fixArraySafety(files: ProjectFile[]): ArraySafetyResult {
  const fixes: ArraySafetyFix[] = [];
  const next = files.map((f) => {
    if (!SCANNABLE.test(f.path)) return f;
    if (
      f.path.startsWith("src/components/ui/") ||
      f.path.startsWith("src/integrations/") ||
      f.path === "src/routeTree.gen.ts"
    ) {
      return f;
    }
    const idents = collectUnsafeIdents(f.content);
    let src = f.content;
    let rewrites = 0;
    if (idents.size > 0) {
      const r = rewriteFile(src, idents);
      src = r.src;
      rewrites += r.rewrites;
    }

    // Final safety net: wrap ANY `{IDENT.map(` / `{IDENT.filter(` inside JSX
    // expression containers. Catches props/derived values we didn't track.
    // Only matches when preceded by `{` (JSX expression start) and the ident
    // is bare (not `obj.IDENT`, not `IDENT?.`, not already wrapped).
    const jsxRe = /(\{|\{\s)([A-Za-z_$][\w$]*)\.(map|filter|forEach|reduce|some|every|find|flatMap|slice|sort)\(/g;
    const quoted = quotedMask(src);
    src = src.replace(jsxRe, (_m, lead: string, id: string, method: string, at: number) => {
      if (quoted[at] === 1 || quoted[at + lead.length] === 1) return _m;
      // Skip if identifier is a known global / safe name
      if (["Array", "Object", "JSON", "Math", "React", "console"].includes(id)) {
        return _m;
      }
      rewrites++;
      return `${lead}(${id} ?? []).${method}(`;
    });

    if (rewrites === 0) return f;
    fixes.push({ path: f.path, identifiers: [...idents], rewrites });
    return { ...f, content: src };
  });

  return { files: next, fixes };
}

