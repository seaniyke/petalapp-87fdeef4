/**
 * Infrastructure, not model-authored code: enforced even on the immutable Pages address.
 * The unpaid-preview mark is a slim strip along the bottom edge, and the page's footer is given the same
 * height of extra room beneath it, so at the end of the page the strip sits under the footer's last line
 * instead of on it. It is never a floating box: one in a corner covered the footer's last line and
 * photographs on a phone. The room is added to the footer, not the page, because built pages differ in
 * which element scrolls.
 *
 * `policy` is set for a product built with its customers' own app: every page is then served with the rule that
 * it may call only its own address, Quarter and the business's assistant. It is added beside the hosting's own
 * rule, and a browser keeps to both.
 */
export function trialWorker(projectId: string, origin: string, policy?: string): string {
  const status = new URL(`/api/public/quarter/products/${projectId}/access`, origin).href;
  return `export default { async fetch(request, env) {
    let access;
    try { const r = await fetch(${JSON.stringify(status)}, {headers: {'Accept':'application/json', 'Cache-Control':'no-store'}}); if(r.ok) access = await r.json(); } catch {}
    if(!access || !access.allowed) return new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Preview paused</title><body style="font-family:system-ui;max-width:36rem;margin:15vh auto;padding:24px"><h1>'+(!access?'Temporarily unavailable':'This preview is paused')+'</h1><p>'+(!access?'Please try again shortly.':'The owner can reactivate this product from Quarter. Nothing has been deleted.')+'</p><p>Powered by Quarter</p></body></html>',{status:!access?503:402,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers); headers.set('Cache-Control','no-store');${policy ? `
    if((headers.get('Content-Type')||'').includes('text/html')) headers.append('Content-Security-Policy', ${JSON.stringify(policy)});` : ""}
    const result = new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    if(access.paid || !(headers.get('Content-Type')||'').includes('text/html')) return result;
    return new HTMLRewriter().on('body',{element(e){e.append('<style>footer:not(article footer):not(blockquote footer):not(figure footer){border-bottom:28px solid transparent!important}</style><a href="https://usequarter.com" style="position:fixed;left:0;right:0;bottom:0;z-index:2147483647;display:block;box-sizing:border-box;height:28px;margin:0;background:#111;color:#fff;padding:0 12px;font:500 12px/28px system-ui,sans-serif;text-align:center;text-decoration:none">Powered by Quarter</a>',{html:true});}}).transform(result);
  }};`;
}
