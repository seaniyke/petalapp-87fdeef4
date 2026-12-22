/** Infrastructure, not model-authored code: enforced even on the immutable Pages address. */
export function trialWorker(projectId: string, origin: string): string {
  const status = new URL(`/api/public/quarter/products/${projectId}/access`, origin).href;
  return `export default { async fetch(request, env) {
    let access;
    try { const r = await fetch(${JSON.stringify(status)}, {headers: {'Accept':'application/json', 'Cache-Control':'no-store'}}); if(r.ok) access = await r.json(); } catch {}
    if(!access || !access.allowed) return new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Preview paused</title><body style="font-family:system-ui;max-width:36rem;margin:15vh auto;padding:24px"><h1>'+(!access?'Temporarily unavailable':'This preview is paused')+'</h1><p>'+(!access?'Please try again shortly.':'The owner can reactivate this product from Quarter. Nothing has been deleted.')+'</p><p>Powered by Quarter</p></body></html>',{status:!access?503:402,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers); headers.set('Cache-Control','no-store');
    const result = new Response(response.body,{status:response.status,statusText:response.statusText,headers});
    if(access.paid || !(headers.get('Content-Type')||'').includes('text/html')) return result;
    return new HTMLRewriter().on('body',{element(e){e.append('<a href="https://usequarter.com" style="position:fixed;z-index:2147483647;bottom:12px;right:12px;background:#111;color:#fff;padding:8px 12px;border-radius:8px;font:12px system-ui;text-decoration:none">Powered by Quarter</a>',{html:true});}}).transform(result);
  }};`;
}
