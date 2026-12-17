import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { quarterInstall } from "@/lib/quarter-console.functions";
import { toast } from "@/lib/notify";
import { panel, quietBtn, useQuarterConsole } from "@/components/quarter/use-console";

export const Route = createFileRoute("/dashboard/install")({ component: InstallPage });

function Code({ label, code }: { label: string; code: string }) {
  return (
    <figure className="mt-4 overflow-hidden rounded-xl border border-border bg-muted">
      <figcaption className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-4 py-2">
        <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
        <button type="button" className="shrink-0 text-xs font-semibold text-foreground underline-offset-4 hover:underline" onClick={() => { void navigator.clipboard.writeText(code).then(() => toast.success("Copied")); }}>Copy</button>
      </figcaption>
      <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-foreground"><code>{code}</code></pre>
    </figure>
  );
}

function InstallPage() {
  const c = useQuarterConsole();
  const load = useServerFn(quarterInstall);
  const partner = c.data?.partner;
  const facts = useQuery({ queryKey: ["quarter-install", c.scope.partner ?? null, partner?.site_slug ?? null, partner?.site_host ?? null], queryFn: () => load({ data: c.scope }), enabled: Boolean(partner) });
  if (!partner) return null;
  if (facts.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  if (facts.isError || !facts.data) return <p role="alert" className="text-sm text-destructive">This page could not be loaded. Refresh to try again.</p>;

  const f = facts.data;
  const bank = f.own_url ?? f.short_url;
  const color = partner.brand_color ?? "#111111", onColor = partner.on_color ?? "#ffffff";
  const settings = <Link to="/dashboard/settings" search={c.scope} className="font-medium text-foreground underline underline-offset-4">Page settings</Link>;

  const button = `<a href="${bank ?? ""}" target="_blank" rel="noopener"
   style="display:inline-block;padding:14px 22px;border-radius:12px;background:${color};color:${onColor};font:600 15px system-ui,sans-serif;text-decoration:none">
  Open your ${partner.name} account
</a>`;
  const reactNative = `// npm install react-native-webview
import { WebView } from "react-native-webview";

export function BankScreen() {
  return <WebView source={{ uri: "${bank ?? ""}" }} sharedCookiesEnabled domStorageEnabled style={{ flex: 1 }} />;
}`;
  const flutter = `// flutter pub add webview_flutter
import 'package:webview_flutter/webview_flutter.dart';

final bank = WebViewController()
  ..setJavaScriptMode(JavaScriptMode.unrestricted)
  ..loadRequest(Uri.parse('${bank ?? ""}'));

// In your screen:  WebViewWidget(controller: bank)`;
  const server = `// On YOUR server. Never put your key in a web page or a phone app.
const res = await fetch("${f.api_base}/sessions", {
  method: "POST",
  headers: { "Authorization": "Bearer " + process.env.QUARTER_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({
    customer_id: "THE-CUSTOMER'S-QUARTER-ID",
    capabilities: ["account", "payments", "cards", "identity"],
    return_url: "https://yourbusiness.com/done"
  })
});
const { session } = await res.json();
// Give session.url to that customer's screen. It works for up to two hours.`;
  const curl = `curl -X POST "${f.api_base}/sessions" \\
  -H "Authorization: Bearer $QUARTER_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"customer_id":"THE-CUSTOMER-QUARTER-ID","capabilities":["account","payments","cards","identity"]}'`;
  const frame = `<iframe src="SESSION_URL_FROM_YOUR_SERVER" title="${partner.name} account"
        style="width:100%;height:760px;border:0;border-radius:16px" allow="clipboard-write"></iframe>`;

  return (
    <div className="space-y-6">
      <section aria-labelledby="addr-h" className={panel}>
        <h2 id="addr-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">1. Your bank's address</h2>
        <p className="mt-1 text-sm text-muted-foreground">This is the whole bank: customers open an account, sign in and move money here. Everything below simply puts this address in front of them.</p>
        {bank ? (
          <div className="mt-4 space-y-3">
            {[f.own_url, f.short_url].filter((u): u is string => Boolean(u)).map((u) => (
              <div key={u} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                <p className="truncate rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground" data-testid="bank-address">{u}</p>
                <button type="button" className={`${quietBtn} shrink-0`} onClick={() => { void navigator.clipboard.writeText(u).then(() => toast.success("Copied")); }}>Copy</button>
                <a className={`${quietBtn} shrink-0`} href={u} target="_blank" rel="noreferrer">Open</a>
              </div>
            ))}
            {f.own_url && f.short_url ? <p className="text-sm text-muted-foreground">Your own address works once its record is in place (step 2). Until then, use the second one.</p> : null}
          </div>
        ) : <p className="mt-4 text-sm text-foreground">Your bank has no address yet. Give it a short name in {settings} and come back; the code below fills itself in.</p>}
      </section>

      <section aria-labelledby="own-h" className={panel}>
        <h2 id="own-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">2. Use your own web address (no code)</h2>
        <p className="mt-1 text-sm text-muted-foreground">Have the bank open at an address like banking.yourbusiness.com. You don't need a website for this.</p>
        {partner.site_host ? (
          <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Record type</dt><dd className="font-mono text-foreground">CNAME</dd>
            <dt className="text-muted-foreground">Name</dt><dd className="break-all font-mono text-foreground">{partner.site_host}</dd>
            <dt className="text-muted-foreground">Points to</dt><dd className="break-all font-mono text-foreground">{f.point_to ?? "Ask Quarter for this value"}</dd>
          </dl>
        ) : <p className="mt-4 text-sm text-foreground">{partner.status === "active" ? <>Type your address in {settings}. You'll then see the one record to add where you manage your domain.</> : "This opens once Quarter approves your business. Your short address works in the meantime."}</p>}
        {partner.site_host ? <p className="mt-3 text-sm text-muted-foreground">Add that record where you manage your domain. The secure certificate is issued by itself afterwards, usually within an hour.</p> : null}
      </section>

      {bank ? (
        <>
          <section aria-labelledby="btn-h" className={panel}>
            <h2 id="btn-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">3. Add a button to your website</h2>
            <p className="mt-1 text-sm text-muted-foreground">Paste this anywhere on your site. It opens your bank in your colour.</p>
            <Code label="Website button" code={button} />
          </section>

          <section aria-labelledby="app-h" className={panel}>
            <h2 id="app-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">4. Open it inside your phone app</h2>
            <p className="mt-1 text-sm text-muted-foreground">Show the bank as a screen in your own app. Customers sign in once and stay signed in.</p>
            <Code label="React Native" code={reactNative} />
            <Code label="Flutter" code={flutter} />
          </section>
        </>
      ) : null}

      <section aria-labelledby="srv-h" className={panel}>
        <h2 id="srv-h" className="font-display text-2xl font-extrabold tracking-[-0.035em] text-foreground">5. Skip the sign-in for customers your app already knows</h2>
        <p className="mt-1 text-sm text-muted-foreground">If people are already signed in to your app, your server can open each customer's account page directly. You need a key from <Link to="/dashboard/developers" search={c.scope} className="font-medium text-foreground underline underline-offset-4">Keys</Link> and the ID Quarter gave that customer when your server registered them.</p>
        <Code label="Your server (JavaScript)" code={server} />
        <Code label="Or from a terminal" code={curl} />
        <p className="mt-4 text-sm text-muted-foreground">Then show the address you got back, in a web view in your app or in a frame on your website:</p>
        <Code label="Website frame" code={frame} />
        <p className="mt-3 text-sm text-muted-foreground">A frame only loads on websites you list under "Websites that may show your pages" in {settings}.{partner.status === "active" ? "" : " Opening customer pages starts once Quarter approves your business."}</p>
      </section>
    </div>
  );
}
