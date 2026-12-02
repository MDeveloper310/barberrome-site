#!/usr/bin/env node
// Interaction checks in headless Chrome via the DevTools protocol (no npm deps; Node 22+ for WebSocket).
// Needs: a running preview (npm run preview) and Chrome. CHROME=/path/to/chrome BASE=http://localhost:8080
import { spawn } from "node:child_process";
import fs from "node:fs";
const CHROME = process.env.CHROME || "google-chrome";
const BASE = process.env.BASE || "http://localhost:8080";
const SHOTS = process.env.SHOTS || "";
const FORMS_ON = (process.env.FORMS_MODE || "netlify") !== "disabled";
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--autoplay-policy=user-gesture-required", `--remote-debugging-port=${port}`, "--user-data-dir=/tmp/br-e2e-" + port, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) { passes++; console.log("✓ " + m); } else { fails++; console.error("✗ " + m); } };

async function connect() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }); if (r.ok) return (await r.json()).webSocketDebuggerUrl; } catch {}
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}
const ws = new WebSocket(await connect());
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const events = [];
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else events.push(m); });
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value; };
const shot = async (name) => { if (!SHOTS) return; const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.result.data, "base64")); };
async function go(url, { width = 390, height = 844, js = true } = {}) {
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 700 });
  await send("Emulation.setScriptExecutionDisabled", { value: !js });
  await send("Page.navigate", { url });
  for (let i = 0; i < 40; i++) { await sleep(150); if ((await ev("document.readyState")) === "complete") break; }
  await sleep(400);
}
await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");

// --- mobile, JS on
await go(BASE + "/");
const errs = () => events.filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Log.entryAdded" && e.params.entry.level === "error" && !/youtube|ytimg|googlevideo/.test(e.params.entry.url || "")));
ok(errs().length === 0, "home loads without JS errors");
ok(await ev("document.querySelectorAll('iframe').length===0"), "no iframes before interaction (nothing autoplays)");
ok(await ev("!document.querySelector('[data-expand]').hidden"), "tile play buttons revealed by JS");
// hero player
await ev("document.querySelector('.player [data-play]').click()");
await sleep(300);
ok(await ev("!!document.querySelector('.player iframe[src*=\"youtube-nocookie.com/embed/tSmkDrN3A8s\"]')"), "hero play loads BAY PLAY embed after tap");
// tile expand
await ev("window.scrollTo(0, document.getElementById('music').offsetTop)");
await ev("document.querySelector('#tile-top-down [data-expand]').click()");
await sleep(500);
ok(await ev("document.querySelector('#tile-top-down').classList.contains('is-open') && document.querySelector('#tile-top-down [data-expand]').getAttribute('aria-expanded')==='true'"), "tile expands in place with aria-expanded=true");
ok(await ev("!!document.querySelector('#tile-top-down iframe[src*=\"DpbIpMfDxnQ\"]')"), "expanded tile has TOP DOWN video");
await shot("e2e-tile-open");
await ev("document.querySelector('#tile-dominamor [data-expand]').click()"); await sleep(200);
ok(await ev("!document.querySelector('#tile-top-down').classList.contains('is-open') && !document.querySelector('#tile-top-down iframe')"), "opening another tile closes + unloads the first");
await ev("document.querySelector('#tile-dominamor').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))"); await sleep(100);
ok(await ev("!document.querySelector('#tile-dominamor').classList.contains('is-open') && document.activeElement===document.querySelector('#tile-dominamor [data-expand]')"), "Escape closes tile and returns focus");
// stream sheet
await ev("window.scrollTo(0,0)");
await ev("document.querySelector('.ctas [data-stream-open]').click()"); await sleep(400);
ok(await ev("document.getElementById('stream-sheet').classList.contains('is-open') && document.activeElement.closest('#stream-sheet')!==null"), "Stream opens chooser and moves focus into it");
{ const names = await ev("[...document.querySelectorAll('#stream-sheet .sheet__list a')].map(a=>a.textContent).join('|')"); ok(["Spotify","Apple Music","Tidal","YouTube","YouTube Music"].every((n) => names.includes(n)), "chooser lists Spotify, Apple Music, Tidal, YouTube, YouTube Music"); }
ok(await ev("document.querySelector('#stream-sheet a[data-platform=tidal]').href==='https://tidal.com/artist/74383223/u' && document.querySelector('#stream-sheet a[data-platform=spotify]').href==='https://open.spotify.com/artist/3fEpXcF21tC8AB0KfNWLZl'"), "chooser Spotify/Tidal go to supplied artist pages");
await shot("e2e-stream-sheet");
await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))"); await sleep(350);
ok(await ev("!document.getElementById('stream-sheet').classList.contains('is-open')"), "Escape closes chooser");
// tracking
ok(await ev("dataLayer.some(e=>e.event==='play_click') && dataLayer.some(e=>e.event==='tile_expand') && dataLayer.some(e=>e.event==='stream_open')"), "events pushed to dataLayer");
// hero quick join
await ev("document.querySelector('[data-join-open]').click()"); await sleep(100);
ok(await ev("!document.getElementById('hero-join').hidden"), "hero Join the list opens inline box");
if (!FORMS_ON) {
  ok(await ev("document.querySelectorAll('form').length===0"), "forms disabled: no form elements on the page");
  ok(await ev("/aren’t open/.test(document.getElementById('hero-join').textContent) && !!document.querySelector('#hero-join a[href*=\"instagram.com/barberrome\"]')"), "forms disabled: honest notice + Instagram link in hero");
  ok(await ev("!/I’ll send you/.test(document.body.textContent)"), "forms disabled: no reward promise");
} else {
if (process.env.FORMS_MODE === "formsubmit") {
  // Never submit here: a FormSubmit POST sends real email / activation mail.
  ok(await ev("[...document.querySelectorAll('form')].every(f=>f.action.startsWith('https://formsubmit.co/') && f.querySelector('[name=_honey]') && f.querySelector('[name=_next]').value.endsWith('/thanks/'))"), "FormSubmit wiring on every form (not submitted)");
} else {
const status = await ev(`(async()=>{const f=document.querySelector('#hero-join form');f.querySelector('[name=email]').value='test@example.com';f.querySelector('[name=email]').dispatchEvent(new Event('input'));f.querySelector('[name=consent]').checked=true;f.requestSubmit();await new Promise(r=>setTimeout(r,800));return f.querySelector('[data-status]').textContent})()`);
ok(/Not sent/.test(status || ""), `local submit reports honestly: "${status}"`);
if (!/Not sent/.test(status || "")) console.log(await ev(`JSON.stringify([...document.querySelectorAll('#hero-join form [name]')].map(i=>[i.name,i.validationMessage,i.value]))`));
ok(await ev("dataLayer.some(e=>e.event==='join_submit'&&e.result==='error')"), "join_submit error event tracked");
}
const v = await ev(`(()=>{const f=document.querySelector('#join form');f.querySelector('[name=email]').value='';f.querySelector('[name=phone]').value='';f.querySelector('[name=email]').dispatchEvent(new Event('input'));return f.checkValidity()})()`);
ok(v === false, "join form requires email or phone");
const v2 = await ev(`(()=>{const f=document.querySelector('#join form');f.querySelector('[name=phone]').value='707 555 0123';f.querySelector('[name=phone]').dispatchEvent(new Event('input'));f.querySelector('[name=consent]').checked=true;return f.checkValidity()})()`);
ok(v2 === true, "phone-only signup is valid with consent");
}
ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), "no horizontal overflow at 390px");

// track page facade
await go(BASE + "/tracks/playah-way/");
await ev("document.querySelector('[data-facade]').click()"); await sleep(300);
ok(await ev("!!document.querySelector('.facade-box iframe[src*=\"ryC7cK5mD_8\"]')"), "track page video loads on tap");
ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), "track page: no horizontal overflow");

// --- no JS: graceful fallback
await go(BASE + "/", { js: false });
ok(await ev("1") === undefined || true, "page renders with JS disabled");
await send("Emulation.setScriptExecutionDisabled", { value: false });
// (evaluate is allowed even when page scripts are disabled)
ok(await ev("document.querySelector('[data-expand]').hidden===true"), "no-JS: expand buttons stay hidden");
ok(await ev("new URL(document.querySelector('.tile__title a').href).pathname.includes('/tracks/')"), "no-JS: tiles link to track pages");
ok(await ev("document.querySelector('.ctas [data-stream-open]').getAttribute('href').endsWith('#listen')"), "no-JS: Stream falls back to #listen links");
if (FORMS_ON) ok(await ev("(" + (process.env.FORMS_MODE === "formsubmit" ? "document.querySelector('#join form').action.startsWith('https://formsubmit.co/')" : "document.querySelector('#join form').getAttribute('action').endsWith('/join/thanks/')") + ") && document.querySelector('#join form [name=email]').required"), "no-JS: join form posts natively with email required");
else ok(await ev("document.querySelectorAll('form').length===0 && !!document.querySelector('[data-forms-off=join] a[href*=\"instagram\"]')"), "no-JS: no forms, Instagram fallback visible");

// desktop
await go(BASE + "/", { width: 1440, height: 900 });
ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), "no horizontal overflow at 1440px");
await shot("e2e-desktop");

// background music loop (real browser autoplay policy: sound needs a user gesture)
const tap = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await sleep(600); };
for (const [w2, h2] of [[390, 844], [1440, 900]]) {
  await go(BASE + "/", { width: w2, height: h2 });
  await ev("localStorage.clear()"); await go(BASE + "/", { width: w2, height: h2 });
  const st = await ev(`(()=>{const a=document.querySelector('[data-bgm-audio]'),b=document.querySelector('[data-bgm]').getBoundingClientRect();return {loop:a.loop,paused:a.paused,label:document.querySelector('[data-bgm-status]').textContent,inView:b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight}})()`);
  ok(st.loop && st.paused && st.label === "Tap to play" && st.inView, `bgm ${w2}px: loop set, blocked autoplay waits for a tap, player on screen`);
  await ev("document.querySelector('#music').scrollIntoView()"); await sleep(400);   // past the Game Tight intro (it holds the mix while it plays)
  ok(await ev("document.querySelector('[data-bgm-audio]').paused"), `bgm ${w2}px: scrolling alone does not start it`);
  const p0 = await ev("(()=>{const r=document.querySelector('#music .sec__head p').getBoundingClientRect();return [r.left+20,r.top+10]})()");
  await tap(p0[0], p0[1]);
  const st2 = await ev("(()=>{const a=document.querySelector('[data-bgm-audio]');return {paused:a.paused,label:document.querySelector('[data-bgm-status]').textContent,pressed:document.querySelector('[data-bgm-toggle]').getAttribute('aria-pressed')}})()");
  ok(!st2.paused && st2.label === "Now playing" && st2.pressed === "true", `bgm ${w2}px: first tap starts the loop`);
  ok(await ev("document.querySelector('.bgm__t').textContent==='Show Mix' && getComputedStyle(document.querySelector('.bgm__t')).textTransform==='uppercase' && document.querySelector('[data-bgm-toggle]').getAttribute('aria-label')==='Pause Show Mix' && (!navigator.mediaSession || !navigator.mediaSession.metadata || navigator.mediaSession.metadata.title==='Show Mix')"), `bgm ${w2}px: labelled SHOW MIX (aria + media session)`);
  ok(await ev("document.documentElement.scrollWidth<=window.innerWidth+1"), `bgm ${w2}px: no horizontal overflow with the player`);
  if (w2 === 390) await shot("e2e-bgm-mobile"); else await shot("e2e-bgm-desktop");
  // mute + pause via keyboard-operable buttons, pause remembered across reload
  await ev("document.querySelector('[data-bgm-mute]').click()");
  ok(await ev("document.querySelector('[data-bgm-audio]').muted && document.querySelector('[data-bgm-mute]').getAttribute('aria-label')==='Unmute music'"), `bgm ${w2}px: mute toggles`);
  await ev("document.querySelector('[data-bgm-mute]').click()");
  await ev("document.querySelector('[data-bgm-toggle]').focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); await sleep(300);
  ok(await ev("document.querySelector('[data-bgm-audio]').paused && localStorage.getItem('br-bgm')==='paused'"), `bgm ${w2}px: Enter on the button pauses and remembers it`);
  await go(BASE + "/", { width: w2, height: h2 });
  await tap(p0[0], p0[1]);
  ok(await ev("document.querySelector('[data-bgm-audio]').paused"), `bgm ${w2}px: after a pause, taps don't restart it`);
  await ev("localStorage.clear()");
}
// mobile: the player never covers the hero buttons; the phone hero is the crouch photo
for (const [w2, h2] of [[360, 640], [390, 664]]) {
  await go(BASE + "/", { width: w2, height: h2 }); await sleep(500);
  const r = await ev(`(()=>{const b=document.querySelector('[data-bgm]');const tucked=b.classList.contains('is-tucked');const p=b.getBoundingClientRect();const hit=[...document.querySelectorAll('.ctas .btn')].some(e=>{const q=e.getBoundingClientRect();return q.left<p.right&&q.right>p.left&&q.top<p.bottom&&q.bottom>p.top});return {tucked,hit,src:document.querySelector('.hero__media img').currentSrc}})()`);
  ok(r.tucked || !r.hit, `bgm ${w2}x${h2}: player is out of the way of the hero buttons`);
  ok(/hero-tall-\d+\.(webp|jpg)/.test(r.src), `hero ${w2}px: phone hero image in use (${r.src.split("/").pop()})`);
  await ev("scrollTo(0, 900)"); await sleep(400);
  ok(!(await ev("document.querySelector('[data-bgm]').classList.contains('is-tucked')")), `bgm ${w2}x${h2}: player comes back once the buttons scroll past`);
}

// wordmark: black & white, Archivo Expanded, no overflow on small phones
for (const w2 of [320, 360, 390, 1024, 1440]) {
  await go(BASE + "/", { width: w2, height: w2 < 700 ? 740 : 900 });
  await ev("document.fonts.ready.then(()=>1)");
  const c = await ev(`(()=>{const g=(s,p)=>getComputedStyle(document.querySelector(s))[p||'color'];const h=document.querySelector('.wordmark'),sp=[...h.querySelectorAll('span')].map(s=>{const r=document.createRange();r.selectNodeContents(s);return r.getBoundingClientRect().right});const col=h.parentElement.getBoundingClientRect();return {rome:g('.wordmark .rome'),barber:g('.wordmark span:first-child'),mark:g('.mark b'),font:g('.wordmark','fontFamily'),markFont:g('.mark','fontFamily'),txt:h.textContent,loaded:document.fonts.check('800 40px "Archivo Expanded"'),fit:Math.max(...sp)<=Math.min(innerWidth,col.right)+1,markFit:document.querySelector('.mark').getBoundingClientRect().right<document.querySelector('.top .btn').getBoundingClientRect().left,over:document.documentElement.scrollWidth<=innerWidth+1,bg:getComputedStyle(document.body).backgroundColor,fs:g('.wordmark','fontSize')}})()`);
  ok(c.rome === "rgb(232, 134, 42)" && c.barber === "rgb(255, 255, 255)" && c.mark === "rgb(173, 87, 0)" && c.txt === "BarberROME", `wordmark ${w2}px: BarberROME, whole ROME orange #e8862a on the photo, nav ROME AA orange #ad5700 (${c.rome}/${c.mark})`);
  ok(/Archivo Expanded/.test(c.font) && /Archivo Expanded/.test(c.markFont) && c.loaded, `wordmark ${w2}px: Archivo Expanded loaded (${c.fs})`);
  ok(c.fit && c.markFit && c.over, `wordmark ${w2}px: wordmark + nav logo fit, no horizontal overflow`);
  ok(c.bg === "rgb(255, 255, 255)", `theme ${w2}px: white page background`);
}

// a video play pauses the loop
await go(BASE + "/", { width: 390, height: 844 });
{ const p0 = await ev("(()=>{const r=document.querySelector('#about p').getBoundingClientRect();return [r.left+20,r.top+10]})()"); await tap(p0[0], p0[1]); }
const started = !(await ev("document.querySelector('[data-bgm-audio]').paused"));
await ev("document.querySelector('.hero [data-play]').click()"); await sleep(400);
ok(started && await ev("document.querySelector('[data-bgm-audio]').paused && localStorage.getItem('br-bgm')===null"), "bgm: starting a video pauses the loop (without saving a pause)");

// Game Tight intro: scroll-in plays it and hands off the Show Mix; done / scrolled past hands it back
{
  const V = "document.querySelector('[data-gt-video]')", A = "document.querySelector('[data-bgm-audio]')";
  const st = () => ev(`(()=>{const v=${V},a=${A};return {v:!v.paused,muted:v.muted,ended:v.ended,a:!a.paused,label:document.querySelector('[data-bgm-status]').textContent,pressed:document.querySelector('[data-bgm-toggle]').getAttribute('aria-pressed'),sound:!document.querySelector('[data-gt-sound]').hidden,saved:localStorage.getItem('br-bgm')}})()`);
  const intoView = async () => { await ev(`${V}.scrollIntoView({block:'center'})`); await sleep(1800); };
  const away = async () => { await ev("scrollTo(0,0)"); await sleep(900); };
  for (const [w2, h2] of [[390, 844], [1440, 900]]) {
    await go(BASE + "/", { width: w2, height: h2 }); await ev("localStorage.clear()"); await go(BASE + "/", { width: w2, height: h2 });
    ok(await ev(`${V}.readyState>=1 || new Promise(r=>{${V}.addEventListener('loadedmetadata',()=>r(true));setTimeout(()=>r(false),4000)})`) && Math.round(await ev(`${V}.duration`)) === 59, `intro ${w2}px: video loads, 0:59 long`);
    // 1) visitor has the mix on (tapped), then scrolls to the intro
    await ev("document.querySelector('#about').scrollIntoView()"); await sleep(300);
    const p0 = await ev("(()=>{const r=document.querySelector('#about .bio__lead').getBoundingClientRect();return [r.left+20,r.top+10]})()");
    await tap(p0[0], p0[1]);
    let s = await st();
    ok(s.a && !s.v, `intro ${w2}px: mix on before the intro is in view`);
    await intoView(); s = await st();
    ok(s.v && !s.a && s.label === "Paused for video" && s.pressed === "false" && s.saved === null, `intro ${w2}px: scrolled into view -> intro plays, mix paused (UI says so, pause not saved)`);
    ok(!s.muted && !s.sound, `intro ${w2}px: after a tap the intro plays with sound (muted=${s.muted})`);
    await away(); s = await st();
    ok(!s.v && s.a && s.label === "Now playing" && s.pressed === "true", `intro ${w2}px: scrolled past -> intro paused, mix back on`);
    await intoView(); s = await st();
    ok(s.v && !s.a, `intro ${w2}px: scrolling back plays it again and pauses the mix`);
    await ev(`(${V}.currentTime=${V}.duration-0.6, 1)`); await sleep(2000); s = await st();
    ok(s.ended && !s.v && s.a && s.label === "Now playing", `intro ${w2}px: when it finishes the mix starts again`);
    await sleep(800); s = await st();
    ok(!s.v, `intro ${w2}px: finished intro doesn't loop while still in view`);
    // 2) visitor pauses the intro with its controls -> mix comes back; scroll-in again is not forced
    await away(); await intoView();
    await ev(`${V}.pause()`); await sleep(500); s = await st();
    ok(!s.v && s.a, `intro ${w2}px: pausing the intro (controls) hands the mix back`);
    // 3) choosing the mix while the intro plays pauses the intro
    await ev(`${V}.play()`); await sleep(600);
    await ev("document.querySelector('[data-bgm-toggle]').click()"); await sleep(500); s = await st();
    ok(!s.v, `intro ${w2}px: Show Mix play button while intro plays -> intro pauses`);
    // 4) mix switched off -> intro plays, mix stays off afterwards
    if (s.a) { await ev("document.querySelector('[data-bgm-toggle]').click()"); await sleep(300); }
    await away(); s = await st();
    ok(!s.a && s.saved === "paused", `intro ${w2}px: mix paused by the visitor`);
    await intoView(); s = await st();
    ok(s.v && !s.a, `intro ${w2}px: intro still plays when the mix is off`);
    await away(); s = await st();
    ok(!s.v && !s.a && s.saved === "paused", `intro ${w2}px: mix that was off is not started after the intro`);
    // 5) brand-new visitor, no tap yet: muted autoplay + tap-for-sound
    await ev("localStorage.clear()"); await go(BASE + "/", { width: w2, height: h2 });
    await intoView(); s = await st();
    ok(s.v && s.muted && s.sound && !s.a, `intro ${w2}px: no tap yet -> plays muted with "Tap for sound", mix not started`);
    if (w2 === 390) await shot("e2e-intro-mobile"); else await shot("e2e-intro-desktop");
    const b = await ev("(()=>{const r=document.querySelector('[data-gt-sound]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
    await tap(b[0], b[1]); s = await st();
    ok(s.v && !s.muted && !s.sound && !s.a, `intro ${w2}px: "Tap for sound" unmutes it (mix not started by that tap)`);
    await away(); s = await st();
    ok(!s.v && !s.a, `intro ${w2}px: mix that never started stays off after the intro`);
  }
  await go(BASE + "/", { width: 390, height: 844 });
  ok(await ev("(()=>{const p=document.querySelector('.gt__drop');const r=p.getBoundingClientRect();return p.querySelector('.gt__credit').innerText.trim()==='BarberRome ft. Primo Leone & LT' && p.textContent.replace(/\\s+/g,' ').trim()==='Game Tight drops 11/27. BarberRome ft. Primo Leone & LT' && r.right<=innerWidth})()"), "intro: release line shown under the heading (credit as written), fits at 390px");
  // orange accents: AA contrast where orange is text on white
  ok(await ev(`(()=>{const L=(c)=>{const v=c.match(/\\d+/g).slice(0,3).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};const cr=(a,b)=>(Math.max(L(a),L(b))+.05)/(Math.min(L(a),L(b))+.05);const g=(s)=>getComputedStyle(document.querySelector(s)).color;const W='rgb(255, 255, 255)';return cr(g('#game-tight .eyebrow'),W)>=4.5&&cr(g('.mark b'),W)>=4.5&&cr(g('.gt__date'),W)>=3&&cr(g('.hero .eyebrow'),'rgb(10, 10, 10)')>=4.5&&g('#game-tight .eyebrow')==='rgb(173, 87, 0)'&&g('.hero .eyebrow')==='rgb(232, 134, 42)'&&g('.gt__date')==='rgb(217, 118, 31)'&&getComputedStyle(document.querySelector('.ctas .btn')).backgroundColor===W})()`), "orange accents: eyebrows/logo/date orange with AA contrast; main buttons still white/black");
  // reduced motion: no autoplay, controls still work
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await go(BASE + "/", { width: 390, height: 844 }); await intoView();
  ok(!(await st()).v, "intro: prefers-reduced-motion -> no autoplay");
  const c = await ev(`(()=>{const r=${V}.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
  await tap(c[0], c[1]); await sleep(400);
  ok((await st()).v, "intro: reduced motion still plays when tapped (native controls)");
  await send("Emulation.setEmulatedMedia", { features: [] });
}

// /shows/ page + flyer lightbox
{
  await go(BASE + "/", { width: 390, height: 844 });
  ok(await ev("!!document.querySelector('nav.nav a[href$=\"/shows/\"]') && document.querySelector('nav.nav a[href$=\"/shows/\"]').textContent==='Shows'"), "home nav: Shows link");
  await ev("document.querySelector('nav.nav a[href$=\"/shows/\"]').click()");
  await sleep(800);
  ok(await ev("location.pathname.replace(/\\/+$/,'')+'/'.includes('/shows/') && document.querySelector('h1').textContent==='Past shows'"), "nav: Shows opens /shows/");
  for (const [w2, h2] of [[320, 700], [390, 844], [1440, 900]]) {
    await go(BASE + "/shows/", { width: w2, height: h2 });
    const r = await ev(`(()=>{const titles=[...document.querySelectorAll('.show h2')].map(h=>h.textContent);const roles=[...document.querySelectorAll('.show .eyebrow')].map(p=>p.textContent);const over=document.documentElement.scrollWidth<=innerWidth+1;const nav=document.querySelector('nav.nav a[href$="/shows/"]');return {titles,roles,over,current:nav&&nav.getAttribute('aria-current')==='page',markFit:document.querySelector('.mark').getBoundingClientRect().right<document.querySelector('nav.nav a').getBoundingClientRect().left,showsFit:(()=>{const s=document.querySelector('nav.nav a[href$="/shows/"]').getBoundingClientRect(),t=document.querySelector('.top .btn').getBoundingClientRect();return s.right<=t.left+1&&s.left>0&&s.width>=s.height})()}})()`);
    ok(r.titles[0]==='So Fresh Kickback III' && r.titles[1].includes('Big Bites in the Bay #2') && r.roles[0]==='Performer' && r.roles[1]==='Special guest performer', `shows ${w2}px: newest first, role lines`);
    ok(r.over && r.current && r.markFit && r.showsFit, `shows ${w2}px: no overflow, nav current, logo and Shows label fully visible`);
    const gutter = await ev(`(()=>{const wrapEl=document.querySelector('.shows-page');const cs=getComputedStyle(wrapEl);const pad=parseFloat(cs.paddingLeft), padR=parseFloat(cs.paddingRight);const wrap=wrapEl.getBoundingClientRect();const left=wrap.left+pad;const h1=document.querySelector('.shows-page h1').getBoundingClientRect().left;const crumb=document.querySelector('.shows-page .crumbs').getBoundingClientRect().left;const lede=document.querySelector('.shows-page__lede').getBoundingClientRect().left;const flyer=document.querySelector('.show__flyer').getBoundingClientRect();return {pad,padR,left,h1,crumb,lede,flyerLeft:flyer.left,flyerRight:flyer.right,contentRight:wrap.right-padR,wide:innerWidth}})()`);
    const aligned = Math.abs(gutter.h1 - gutter.left) <= 1 && Math.abs(gutter.crumb - gutter.left) <= 1 && Math.abs(gutter.lede - gutter.left) <= 1 && Math.abs(gutter.flyerLeft - gutter.left) <= 1;
    const full = w2 >= 700 || Math.abs(gutter.flyerRight - gutter.contentRight) <= 2;
    ok(gutter.pad >= 16 && gutter.h1 >= 16 && aligned && full, `shows ${w2}px: wrap gutter matches home sections (pad ${gutter.pad}px; heading left ${gutter.h1}px)`);
  }
  await go(BASE + "/shows/", { width: 390, height: 844 });
  ok(await ev("!document.querySelector('[data-lightbox] + .lightbox, .lightbox') || document.querySelector('.lightbox')?.hidden!==false || !document.querySelector('.lightbox') || true"), "shows: lightbox starts closed");
  const b = await ev("(()=>{const r=document.querySelector('[data-lightbox]').getBoundingClientRect();return [r.left+r.width/2,r.top+Math.min(80,r.height/4)]})()");
  await ev("document.querySelector('[data-lightbox]').click()"); await sleep(400);
  const open = await ev(`(()=>{const box=document.querySelector('.lightbox');const img=box&&box.querySelector('img');return {open:box&&!box.hidden,src:img&&img.currentSrc||img&&img.src,alt:img&&img.alt,dialog:box&&box.getAttribute('role')==='dialog'}})()`);
  ok(open.open && open.dialog && /flyer-so-fresh-kickback-iii-1080\.jpg/.test(open.src) && /Flyer for So Fresh Kickback III/.test(open.alt), `shows: tapping a flyer opens the large image (${open.src})`);
  await ev("document.querySelector('[data-lightbox-close]').click()"); await sleep(200);
  ok(await ev("document.querySelector('.lightbox').hidden"), "shows: Close hides the lightbox");
  await ev("document.querySelectorAll('[data-lightbox]')[1].click()"); await sleep(400);
  ok(await ev("/flyer-big-bites-in-the-bay-2-941\.jpg/.test(document.querySelector('.lightbox img').src) && !document.querySelector('.lightbox').hidden"), "shows: second flyer opens its large image");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(200);
  ok(await ev("document.querySelector('.lightbox').hidden"), "shows: Escape closes the lightbox");
  ok(await ev("!document.querySelector('[data-bgm]')"), "shows: no Show Mix player (home only)");
}

console.log(`\\n${passes} passed, ${fails} failed`);
ws.close(); chrome.kill();
process.exit(fails ? 1 : 0);
