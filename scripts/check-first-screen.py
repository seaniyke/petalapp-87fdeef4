import asyncio, subprocess
from pathlib import Path
from playwright.async_api import async_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
Path('/tmp/browser/first-screen').mkdir(parents=True, exist_ok=True)
script='''const fs=require("fs"); const ts=require("typescript"); const s=fs.readFileSync("builder/src/verify.ts","utf8"); const a=s.indexOf("export function inspectDom"); const b=s.indexOf("interface PageWatch",a); console.log(ts.transpileModule(s.slice(a,b).replace("export function","function"),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);'''
probe=subprocess.check_output(['bun','-e',script],cwd=ROOT,text=True)

async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True)
  page=await b.new_page(viewport={'width':1280,'height':1800})
  try:
   await page.goto('http://localhost:8080/quarter',wait_until='domcontentloaded')
   await expect(page.get_by_role('heading',name='Build or embed financial products.',exact=True)).to_be_visible()
   await expect(page.get_by_role('button',name='Fintech app',exact=True)).to_be_visible()
   await page.screenshot(path='/tmp/browser/first-screen/quarter.png')
   print('PASS running Quarter page at 1280x1800')
   # Use a routed local document, not application modules or live business writes.
   await page.route('http://localhost:8080/quality-fixture',lambda r:r.fulfill(content_type='text/html',body='<html><body><main><h1>Move money confidently</h1></main></body></html>'))
   await page.goto('http://localhost:8080/quality-fixture')
   await expect(page.get_by_role('heading',name='Move money confidently',exact=True)).to_be_visible()
   # Probe only considers the home URL. Switch history locally without making a request.
   await page.evaluate("history.replaceState({},'', '/')")
   for width,height in [(1280,900),(390,844)]:
    await page.set_viewport_size({'width':width,'height':height})
    for case in ['clean','no-visual','long-title','offscreen-action','broken-photo']:
     title='Move money confidently' if case!='long-title' else '<br>'.join(['Long title']*7)
     image='<svg aria-label="Product visual" width="240" height="100"><rect width="240" height="100" fill="blue"/></svg>' if case!='no-visual' else ''
     if case=='broken-photo': image='<img alt="Product visual" src="data:image/png;base64,broken" width="240" height="100">'
     gap='margin-top:1000px;' if case=='offscreen-action' else ''
     await page.set_content(f'<html><body style="margin:0"><main><section><h1 style="font:40px/44px sans-serif;margin:10px 0">{title}</h1><button style="width:130px;height:44px;{gap}">Get started</button>{image}</section></main></body></html>')
     await expect(page.get_by_role('button',name='Get started',exact=True)).to_be_attached()
     result=await page.evaluate('()=>{'+probe+';return inspectDom()}')
     findings=result['problems']
     if case=='clean': assert not findings,findings
     if case in ['no-visual','broken-photo']: assert any('no loaded photograph' in x for x in findings),findings
     if case=='long-title': assert any('wraps to 7 lines' in x for x in findings),findings
     if case=='offscreen-action': assert any('must scroll to act' in x for x in findings),findings
     print(f'PASS {width} {case}: {findings}')
   for url in ['https://petal-82ddbd093c04.pages.dev/','https://monexahq.com/']:
    for width,height in [(1280,900),(390,844)]:
     await page.set_viewport_size({'width':width,'height':height})
     await page.goto(url,wait_until='domcontentloaded')
     await expect(page.get_by_role('heading',name='The Smarter Way to Send, Spend & Trade.',exact=True) if 'monexahq' in url else page.get_by_role('heading',level=1)).to_be_visible()
     await page.wait_for_function("document.fonts.status === 'loaded' && Array.from(document.images).filter(i=>{const r=i.getBoundingClientRect();return r.top>=0 && r.top<innerHeight && r.width>120 && r.height>80}).every(i=>i.complete)")
     result=await page.evaluate('()=>{'+probe+';return inspectDom()}')
     print(f'LIVE {url} {width}: {result["problems"]}')
  except Exception:
   print('FAILED at',page.url); print(await page.locator('body').aria_snapshot()); await page.screenshot(path='/tmp/browser/first-screen/failure.png'); raise
  finally: await b.close()
asyncio.run(main())
