(function(){
if (window.top !== window.self || location.origin !== window.__DEV54_CONFIG__.origin) return;
if (window.__dev54Native) return; window.__dev54Native = true;
var ALLOWED = {test:function(url){return url.origin === window.__DEV54_CONFIG__.origin;}};
function P(){ return window.__DEV54_PLUGINS__ || {}; }
function ready(fn){ var n=0; (function t(){ if (P().App && document.body) return fn(); if (n++<300) setTimeout(t,100); })(); }
ready(function(){
  var p=P(), App=p.App, Haptics=p.Haptics, Browser=p.Browser, Share=p.Share, Bio=p.BiometricAuth;
  // Fingerprint / face unlock on open and after 60s in the background
  var locked=false, hiddenAt=0, LOCK_AFTER=60000;
  function bioOff(){ try{return localStorage.getItem('dev54_biometric_off')==='1';}catch(e){return false;} }
  function overlay(show){
    var o=document.getElementById('dev54-lock');
    if(!show){ if(o) o.remove(); return; }
    if(o) return;
    o=document.createElement('div'); o.id='dev54-lock';
    o.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#006B68;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;font-family:system-ui,sans-serif';
    o.innerHTML='<img src="/dev54-touch-icon.png" style="width:72px;height:72px;border-radius:18px;background:#fff" alt=""><div style="font-size:20px;font-weight:600">Dev54App is locked</div><button id="dev54-unlock" style="background:#fff;color:#006B68;border:0;border-radius:10px;padding:12px 24px;font-size:16px;font-weight:600">Unlock</button>';
    o.querySelector('img').remove();
    o.querySelector('div').textContent=window.__DEV54_CONFIG__.appName+' is locked';
    o.style.background=window.__DEV54_CONFIG__.backgroundColor;
    (document.body||document.documentElement).appendChild(o);
    document.getElementById('dev54-unlock').onclick=unlock;
  }
  function unlock(){
    if(!Bio) { locked=false; overlay(false); return; }
    Bio.authenticate({reason:'Unlock '+window.__DEV54_CONFIG__.appName,cancelTitle:'Cancel',allowDeviceCredential:true,androidTitle:'Unlock '+window.__DEV54_CONFIG__.appName,androidSubtitle:'Use your fingerprint, face or phone PIN'})
      .then(function(){ locked=false; overlay(false); if(Haptics) Haptics.notification({type:'SUCCESS'}); })
      .catch(function(){ if(Haptics) Haptics.notification({type:'ERROR'}); });
  }
  function lock(){
    if(!window.__DEV54_CONFIG__.biometrics) return;
    if(window.__DEV54_CONFIG__.platform === 'ios') { p.Dev54Device.lock().catch(function(){}); return; }
    if(!Bio || bioOff() || locked) return;
    Bio.checkBiometry().then(function(r){
      if(!(r.isAvailable || r.deviceIsSecure)) return;
      locked=true; overlay(true); unlock();
    }).catch(function(){});
  }
  if(window.__DEV54_CONFIG__.platform !== 'ios') lock();
  App.addListener('appStateChange',function(s){
    if(!s.isActive){ hiddenAt=Date.now(); }
    else if(hiddenAt && Date.now()-hiddenAt>LOCK_AFTER){ lock(); }
  });
  window.Dev54AppNative=Object.assign({},window.__DEV54_INTEGRATIONS__,{ setBiometricLock:function(on){
    if(window.__DEV54_CONFIG__.platform === 'ios') throw new Error('iOS lock is configured in the app settings');
    try{ on?localStorage.removeItem('dev54_biometric_off'):localStorage.setItem('dev54_biometric_off','1'); }catch(e){} }, lock:lock });
  // Hardware back button
  App.addListener('backButton',function(e){
    if(locked) { App.minimizeApp(); return; }
    var dlg=document.querySelector('[role="dialog"][data-state="open"]');
    if(dlg){ document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return; }
    if(e.canGoBack || history.length>1) history.back(); else App.minimizeApp();
  });
  // Vibration on taps
  var last=0;
  document.addEventListener('click',function(ev){
    var el=ev.target && ev.target.closest && ev.target.closest('button,[role="button"],a,[role="tab"],[role="switch"],input[type="checkbox"],input[type="radio"]');
    if(!el || !Haptics) return; var now=Date.now(); if(now-last<60) return; last=now;
    Haptics.impact({style:'LIGHT'}).catch(function(){});
  },true);
  // Outside links open in an in-app browser sheet
  document.addEventListener('click',function(ev){
    var a=ev.target && ev.target.closest && ev.target.closest('a[href]'); if(!a||!Browser) return;
    var u; try{ u=new URL(a.href, location.href); }catch(e){ return; }
    if(/^(tel|mailto|sms|whatsapp):/.test(u.protocol)) return;
    if(!/^https?:$/.test(u.protocol) || ALLOWED.test(u)) return;
    ev.preventDefault(); Browser.open({url:u.href, toolbarColor:window.__DEV54_CONFIG__.backgroundColor});
  },true);
  var wo=window.open; window.open=function(url){
    try{ var u=new URL(url, location.href); if(Browser && /^https?:$/.test(u.protocol) && !ALLOWED.test(u)){ Browser.open({url:u.href,toolbarColor:window.__DEV54_CONFIG__.backgroundColor}); return null; } }catch(e){}
    return wo.apply(window, arguments);
  };
  // Native share sheet (receipts, referral links)
  if(Share){ navigator.share=function(d){ d=d||{}; return Share.share({title:d.title,text:d.text,url:d.url,dialogTitle:'Share'}).then(function(){}); }; navigator.canShare=function(){return true;}; }
  // Success / error vibration for toasts and alerts
  if(Haptics && window.MutationObserver){
    new MutationObserver(function(ms){ ms.forEach(function(m){ m.addedNodes.forEach(function(n){
      if(n.nodeType!==1) return; var t=n.getAttribute&&(n.getAttribute('data-type')||n.getAttribute('role'));
      if(t==='success') Haptics.notification({type:'SUCCESS'}).catch(function(){});
      else if(t==='error'||t==='alert') Haptics.notification({type:'ERROR'}).catch(function(){});
    }); }); }).observe(document.documentElement,{childList:true,subtree:true});
  }
  // Offline notice
  function net(){ var b=document.getElementById('dev54-offline');
    if(navigator.onLine){ if(b) b.remove(); return; }
    if(b) return; b=document.createElement('div'); b.id='dev54-offline';
    b.style.cssText='position:fixed;left:0;right:0;top:env(safe-area-inset-top,0);z-index:2147483646;background:#B42318;color:#fff;text-align:center;font:600 14px system-ui;padding:8px';
    b.textContent='No internet connection'; document.body.appendChild(b); }
  window.addEventListener('online',net); window.addEventListener('offline',net); net();
});
})();
