#!/usr/bin/env node
// Static checks on dist/: SEO tags, one H1, heading order, alt text, internal links,
// JSON-LD validity, forms wiring, sitemap/robots, JS syntax, no secrets.
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, process.env.OUT_DIR || "dist");
const site = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/site.json"), "utf8"));
const SITE_URL = (process.env.SITE_URL || site.siteUrl || process.env.URL || "http://localhost:8080")  // same order as build.mjs
  .replace(/\/+$/, "");
const BASE = new URL(SITE_URL).pathname.replace(/\/+$/, "");   // "" or e.g. "/barberrome-site"
const FORMS_ON = (process.env.FORMS_MODE || "netlify") !== "disabled";
const FS = process.env.FORMS_MODE === "formsubmit";
let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) passes++; else { fails++; console.error("✗ " + msg); } };

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = walk(DIST);
const pages = files.filter((f) => f.endsWith(".html"));
const strip = (s) => s.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "");
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? decode(m[1]) : null; };

const resolveLocal = (href) => {
  const u = new URL(href, "http://x/");
  if (BASE && !(u.pathname === BASE || u.pathname.startsWith(BASE + "/"))) return null; // must live under the base path
  let p = path.join(DIST, decodeURIComponent(u.pathname.slice(BASE.length) || "/"));
  if (u.pathname.endsWith("/")) p = path.join(p, "index.html");
  return fs.existsSync(p) ? { p, hash: u.hash.slice(1) } : null;
};

for (const f of pages) {
  const rel = "/" + path.relative(DIST, f);
  const html = fs.readFileSync(f, "utf8");
  const body = strip(html);
  const h1s = body.match(/<h1[\s>]/g) || [];
  ok(h1s.length === 1, `${rel}: expected 1 <h1>, found ${h1s.length}`);
  // heading order: no jumps of more than one level
  const levels = [...body.matchAll(/<h([1-6])[\s>]/g)].map((m) => +m[1]);
  levels.forEach((l, i) => { if (i) ok(l <= levels[i - 1] + 1, `${rel}: heading jumps h${levels[i - 1]} → h${l}`); });
  ok(/<html lang="en">/.test(html), `${rel}: lang attr`);
  ok(/<meta name="viewport"/.test(html), `${rel}: viewport`);
  ok(/<link rel="canonical" href="[^"]+">/.test(html), `${rel}: canonical`);
  for (const p of ["og:title", "og:description", "og:image", "og:url", "og:type"]) ok(html.includes(`property="${p}"`), `${rel}: ${p}`);
  for (const p of ["twitter:card", "twitter:title", "twitter:description", "twitter:image"]) ok(html.includes(`name="${p}"`), `${rel}: ${p}`);
  // images
  for (const tag of body.match(/<img\b[^>]*>/g) || []) {
    const alt = attr(tag, "alt");
    ok(alt !== null, `${rel}: <img> without alt: ${tag.slice(0, 80)}`);
    const src = attr(tag, "src");
    ok(src && resolveLocal(src), `${rel}: missing image ${src}`);
    for (const s of (attr(tag, "srcset") || "").split(",").map((x) => x.trim().split(" ")[0]).filter(Boolean)) ok(resolveLocal(s), `${rel}: missing srcset ${s}`);
  }
  for (const tag of body.match(/<source\b[^>]*>/g) || []) for (const s of (attr(tag, "srcset") || "").split(",").map((x) => x.trim().split(" ")[0]).filter(Boolean)) ok(resolveLocal(s), `${rel}: missing source ${s}`);
  // internal links + anchors
  for (const m of body.matchAll(/\shref="([^"]+)"/g)) {
    const href = decode(m[1]);
    if (/^(https?:|mailto:|tel:)/.test(href)) { if (href.startsWith("http:") && !href.includes("localhost") && !href.startsWith(SITE_URL + "/")) ok(false, `${rel}: insecure link ${href}`); continue; }
    const target = href.startsWith("#") ? { p: f, hash: href.slice(1) } : resolveLocal(href);
    ok(target, `${rel}: broken internal link ${href}`);
    if (target && target.hash) ok(fs.readFileSync(target.p, "utf8").includes(`id="${target.hash}"`), `${rel}: missing anchor ${href}`);
  }
  // JSON-LD
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); passes++; } catch { ok(false, `${rel}: invalid JSON-LD`); }
  }
  // forms
  for (const form of body.match(/<form\b[^>]*>[\s\S]*?<\/form>/g) || []) {
    const name = attr(form.match(/<form\b[^>]*>/)[0], "name");
    const action = attr(form.match(/<form\b[^>]*>/)[0], "action");
    if (FS) {
      ok(/^https:\/\/formsubmit\.co\//.test(action) && /name="_honey"/.test(form) && /formsubmit\.co/.test(form.replace(/action="[^"]*"/, "")), `${rel}: FormSubmit action, _honey and disclosure`);
      const next = (form.match(/name="_next" value="([^"]+)"/) || [])[1];
      ok(next && next.startsWith(SITE_URL + "/") && resolveLocal(new URL(next).pathname), `${rel}: _next points at a built thank-you page (${next})`);
      ok(!/data-netlify/.test(form), `${rel}: no Netlify attrs in FormSubmit mode`);
    } else {
      ok(/data-netlify="true"/.test(form) && /netlify-honeypot="bot-field"/.test(form) && /name="bot-field"/.test(form), `${rel}: form missing Netlify/honeypot wiring`);
      ok(form.includes(`name="form-name" value="${name}"`), `${rel}: form-name hidden input for ${name}`);
      ok(action && resolveLocal(action), `${rel}: form action ${action} has no page`);
    }
    if (name === "join") ok(/name="consent"[^>]*required/.test(form), `${rel}: join form needs explicit consent checkbox`);
  }
  ok(html.includes(`<link rel="canonical" href="${SITE_URL}/`), `${rel}: canonical uses SITE_URL ${SITE_URL}`);
  if (!FORMS_ON) {
    ok(!/<form\b/.test(body), `${rel}: no <form> when forms are disabled`);
    ok(!/data-netlify|\/join\/thanks\//.test(body), `${rel}: no Netlify form/thank-you wiring when disabled`);
    ok(!/I’ll send you/.test(body), `${rel}: no reward promise when forms are disabled`);
  }
  // iframes must not be in static HTML (embeds load on tap only)
  ok(!/<iframe/.test(body), `${rel}: static iframe found (embeds must load on interaction)`);
  ok(!/\bautoplay\b(?![^<]*muted)/.test(body.replace(/<video[^>]*muted[^>]*>/g, "")), `${rel}: autoplay without muted`);
}

// home-specific exact SEO strings
const home = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
ok(home.includes(`<title>BarberRome | Bay Area Rapper | Vallejo &amp; San Francisco</title>`), "home: exact <title>");
ok(home.includes(`<meta name="description" content="BarberRome is a Bay Area rapper from San Francisco living in Vallejo. Stream BAY PLAY, TOP DOWN, Funky Flow and more. Barber and rapper.">`), "home: exact meta description");
const ld = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const artist = ld["@graph"].find((n) => n["@type"] === "MusicGroup");
const person = ld["@graph"].find((n) => n["@type"] === "Person");
ok(artist && artist.name === "BarberRome" && artist.genre && artist.location.length === 2, "home: MusicGroup name/genre/location");
ok(artist.sameAs.includes("https://www.instagram.com/barberrome/"), "home: Instagram in sameAs");
ok(person && person.homeLocation.address.addressLocality === "Vallejo", "home: Person homeLocation Vallejo");
ok(artist.track.length === 5, "home: 5 tracks in schema");
// first scroll dual identity
ok(/Barber since 11/.test(home) && /class="dual"/.test(home), "home: barber + rapper identity in first scroll");
ok(!/(since|at|was) 12\b/.test(home), "home: no leftover 'since 12' (owner's bio says 11)");
{ // About section: owner-supplied bio, verbatim, after the story rail
  // the podcast block under the bio is checked separately below; the bio itself must stay verbatim
  const sec = ((home.match(/<section class="sec bio" id="about"[\s\S]*?<\/section>/) || [""])[0]).split('<div class="wrap bio__pod"')[0];
  const txt = [...sec.matchAll(/<(?:h2|p)[^>]*>([\s\S]*?)<\/(?:h2|p)>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")).trim()).filter((t) => t !== "About");
  const want = [site.bio.headline, ...site.bio.paragraphs, site.bio.tagline];
  ok(sec && JSON.stringify(txt) === JSON.stringify(want), `home: About bio renders verbatim (${txt.length}/${want.length} blocks)`);
  ok(home.indexOf('class="hero"') < home.indexOf('id="about"') && home.indexOf('id="about"') < home.indexOf('class="dual"') && home.indexOf('id="about"') < home.indexOf('id="music"'), "home: About is the first section after the hero (before the Barber/Rapper strip and music)");
}
if (FORMS_ON) ok((home.match(/name="join"/g) || []).length >= 2, "home: join form in hero and after grid");
else ok((home.match(/data-forms-off="join"/g) || []).length >= 2 && home.includes('data-forms-off="booking"') && home.includes(site.links.instagram), "home: honest signup/booking notices with Instagram fallback");
ok((home.match(/data-tile/g) || []).length === 5, "home: 5 track tiles");

// streaming services (user-supplied artist URLs)
const SPOT = "https://open.spotify.com/artist/3fEpXcF21tC8AB0KfNWLZl", TIDAL = "https://tidal.com/artist/74383223/u", APPLE = "https://music.apple.com/us/artist/barberrome/1876771221";
for (const u of [SPOT, TIDAL, APPLE]) ok(artist.sameAs.includes(u), `home: ${u} in schema sameAs`);
ok(!artist.sameAs.some((u) => /[?&](si|utm_)/.test(u)), "schema sameAs has no tracking params");
for (const f of pages) {
  const h = fs.readFileSync(f, "utf8"), rel = path.relative(DIST, f);
  ok(!/open\.spotify\.com\/search/.test(h), `${rel}: no Spotify search links`);
  ok(!/si=kZyB|utm_source/.test(h), `${rel}: no tracking params in links`);
  ok(!/class="lyric"|lyricSnippet|Lyric/.test(strip(h)), `${rel}: no lyric section`);
  ok(h.includes(`href="${TIDAL}"`) && h.includes(`href="${SPOT}"`), `${rel}: Spotify + Tidal artist links present`);
}
for (const t of JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/tracks.json"), "utf8"))) {
  const h = fs.readFileSync(path.join(DIST, `tracks/${t.slug}/index.html`), "utf8");
  ok(h.includes(`href="${t.appleMusic.replace(/&/g, "&amp;")}"`), `${t.slug}: verified Apple track link kept`);
  ok((h.match(/data-platform="tidal"/g) || []).length >= 2, `${t.slug}: Tidal on track page + chooser`);
  if (!t.spotify) ok(/aria-label="Spotify: BarberRome artist page"/.test(h) && /artist page<\/small>/.test(h), `${t.slug}: Spotify fallback labeled as artist page`);
}

// sitemap + robots
const sm = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8");
const smUrls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
ok(smUrls.length === 8, `sitemap: 8 URLs (got ${smUrls.length})`);
ok(smUrls.includes(SITE_URL + "/shows/"), "sitemap: includes /shows/");
for (const u of smUrls) ok(u.startsWith(SITE_URL + "/") && resolveLocal(new URL(u).pathname), `sitemap: ${u} has no page / wrong host`);
const robots = fs.readFileSync(path.join(DIST, "robots.txt"), "utf8");
ok(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`), "robots: sitemap line");
for (const p of (FORMS_ON ? ["join/thanks/index.html", "booking/thanks/index.html", "404.html"] : ["404.html"])) ok(/noindex/.test(fs.readFileSync(path.join(DIST, p), "utf8")), `${p}: noindex`);

// JS syntax
for (const f of [...walk(path.join(ROOT, "src/assets/js")), ...walk(path.join(ROOT, "scripts")).filter((f) => f.endsWith(".mjs")), ...walk(path.join(ROOT, "netlify/functions"))]) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); passes++; } catch (e) { ok(false, `syntax: ${f}\n${e.stderr}`); }
}

// secrets scan (source + dist)
const SECRET = /(sk_live_|sk_test_|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abp]-|ghp_[0-9A-Za-z]{36}|-----BEGIN [A-Z ]*PRIVATE KEY|api[_-]?key\s*[:=]\s*["'][^"']{12,}|hooks\.zapier\.com\/hooks\/catch\/\d+)/i;
for (const f of [...walk(path.join(ROOT, "src")), ...walk(path.join(ROOT, "scripts")), ...walk(path.join(ROOT, "netlify")), ...files, path.join(ROOT, "netlify.toml")]) {
  if (/\.(jpg|webp|woff2|png|mp4)$/.test(f) || f.endsWith("test.mjs")) continue;
  ok(!SECRET.test(fs.readFileSync(f, "utf8")), `secret-like string in ${path.relative(ROOT, f)}`);
}

// image cache-busting: every image reference carries ?v=<first 8 hex of sha1(file)>
{
  const sha = (f) => crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex").slice(0, 8);
  let refs = 0, bad = [];
  for (const f of pages) {
    const html = fs.readFileSync(f, "utf8");
    for (const m of html.matchAll(/\/assets\/img\/([A-Za-z0-9._-]+\.(?:jpg|webp|png))(\?v=([0-9a-f]{8}))?/g)) {
      refs++;
      const file = path.join(DIST, "assets/img", m[1]);
      if (!m[3] || !fs.existsSync(file) || sha(file) !== m[3]) bad.push(`${path.relative(DIST, f)}: ${m[0]}`);
    }
  }
  ok(refs > 0 && bad.length === 0, `all ${refs} image refs are versioned with their content hash` + (bad.length ? ` — bad: ${bad.slice(0, 5).join(", ")}` : ""));
}

// share image: same URL for og + twitter, on the same scheme as the live site, typed + sized
{
  const og = (home.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || "";
  const tw = (home.match(/<meta name="twitter:image" content="([^"]+)"/) || [])[1] || "";
  ok(og && og === tw && og.startsWith(SITE_URL + "/assets/img/og-barberrome.jpg?v="), `home: og:image === twitter:image on the site origin (${og})`);
  ok(/og:image:type" content="image\/jpeg"/.test(home) && /og:image:width" content="1200"/.test(home) && /og:image:height" content="630"/.test(home) && /og:image:alt" content="[^"]+"/.test(home), "home: og:image type/size/alt present");
  ok(SITE_URL.startsWith("https:") || !/og:image:secure_url/.test(home), "home: no https secure_url advertised while the site runs on http");
}

// hero: desktop = California livin' car; mobile = owner crouch photo. Share image is also the crouch photo.
ok(/<span class="cap-wide">Still from the “California livin’” video<\/span>/.test(home) && /<span class="cap-tall">Photo supplied by BarberRome<\/span>/.test(home), "hero: desktop credits California livin'; mobile credits owner photo");
ok(/On phones: BarberRome crouching beside his 5.0 convertible/.test(home), "hero img alt names the crouch photo on phones");
ok(/og:image:alt" content="BarberRome beside the 5.0 convertible"/.test(home), "home: og/twitter alt describes owner crouch photo beside the 5.0");

// black & white theme (Nov 18 2026): no orange left, white page, BarberROME wordmark in Archivo Expanded (OFL)
{
  const css = fs.readFileSync(path.join(DIST, "assets/css/site.css"), "utf8");
  ok(/--bg:#ffffff/.test(css) && /--ink:#0a0a0a/.test(css) && /--gold:#ad5700; --gold-2:#ad5700; --gold-lg:#d9761f;/.test(css) && /--gold:#e8862a; --gold-2:#f4a65a; --gold-lg:#e8862a;/.test(css), "css: white/black palette with orange accent (#e8862a on black panels, AA #ad5700 / #d9761f on white)");
  ok(/\.wordmark \.rome\{color:var\(--gold\)\}/.test(css) && /\.mark b\{color:var\(--gold\)/.test(css) && /\.gt__date\{[^}]*color:var\(--gold-lg\)/.test(css), "css: whole ROME orange (hero + nav), release date orange");
  ok(/\.btn--gold\{--b:var\(--ink\)/.test(css) && /\.btn--solid-gold\{--b:var\(--ink\)/.test(css) && /\.bgm__play\{[^}]*background:#fff/.test(css), "css: main buttons stay black/white (orange is accent only)");
  ok(/@font-face\{font-family:"Archivo Expanded";font-weight:800;[^}]*archivo-expanded-800\.woff2/.test(css) && /\.wordmark\{font-family:var\(--wm\)/.test(css) && /\.mark\{font:800 [^;]*var\(--wm\)/.test(css) && /--wm:"Archivo Expanded"/.test(css), "css: wordmark + nav logo use the self-hosted Archivo Expanded");
  ok(fs.existsSync(path.join(DIST, "assets/fonts/archivo-expanded-800.woff2")) && /Open Font License/.test(fs.readFileSync(path.join(DIST, "assets/fonts/OFL-Archivo.txt"), "utf8")), "fonts: Archivo woff2 shipped with its OFL licence");
  ok(/<h1 class="wordmark" id="h1"><span>Barber<\/span><span class="rome">ROME<\/span><\/h1>/.test(home) && /<a class="mark"[^>]*>Barber<b>ROME<\/b><\/a>/.test(home), "wordmark + nav logo typed BarberROME (owner's casing)");
  ok(/<meta name="theme-color" content="#ffffff">/.test(home) && /rel="preload" href="[^"]*archivo-expanded-800\.woff2"/.test(home), "home: white theme-color, wordmark font preloaded");
  ok(/#e8862a/.test(fs.readFileSync(path.join(DIST, "assets/favicon.svg"), "utf8")) && !/6e1d24/.test(fs.readFileSync(path.join(DIST, "assets/favicon.svg"), "utf8")), "favicon: black/white with the orange accent");
}

// Game Tight intro video right under the bio
{
  const i1 = home.indexOf('id="about"'), i2 = home.indexOf('id="game-tight"'), i3 = home.indexOf('class="dual"');
  ok(i1 > 0 && i2 > i1 && i3 > i2, "home: Game Tight section sits right after the bio");
  const v = (home.match(/<video data-gt-video[^>]*>/) || [""])[0];
  ok(/\scontrols\b/.test(v) && /playsinline/.test(v) && /preload="metadata"/.test(v) && !/\sautoplay\b/.test(v) && /poster="[^"]*\/assets\/img\/game-tight-poster\.jpg\?v=[0-9a-f]{8}"/.test(v) && /aria-label="Game Tight intro video by BarberRome \(0:59\)"/.test(v), "video: controls, playsinline, poster, labelled, no markup autoplay");
  ok(/<source src="[^"]*\/assets\/video\/game-tight\.mp4\?v=[0-9a-f]{8}" type="video\/mp4">/.test(home), "video: cache-busted MP4 source");
  ok(/<p class="gt__drop"><span class="gt__date">Game Tight drops 11\/27\.<\/span> <span class="gt__credit">BarberRome ft\. Primo Leone &amp; LT<\/span><\/p>/.test(home) && !/starts when you scroll/.test(home) && !/datePublished/.test(home.slice(home.indexOf('"VideoObject"'), home.indexOf('"VideoObject"') + 600)), "video: release line (drops 11/27, ft. Primo Leone & LT), no autoplay blurb, no guessed date");
  ok(/data-gt-sound hidden aria-label="Turn on sound for the Game Tight intro"/.test(home) && /<figcaption>Game Tight intro · 0:59<\/figcaption>/.test(home), "video: tap-for-sound button + caption");
  const mp4 = path.join(DIST, "assets/video/game-tight.mp4");
  ok(fs.existsSync(mp4) && fs.statSync(mp4).size < 25e6, `video: MP4 shipped and under 25 MB (${fs.existsSync(mp4) ? (fs.statSync(mp4).size / 1e6).toFixed(1) : "?"} MB)`);
  ok(fs.readFileSync(mp4).subarray(0, 64).includes(Buffer.from("moov")) || fs.readFileSync(mp4).subarray(0, 4096).indexOf("moov") >= 0, "video: faststart (moov before mdat)");
  ok(/"@type":"VideoObject",("@id":"[^"]+",)?"name":"Game Tight intro — BarberRome"[^<]*"duration":"PT59S"/.test(home), "home: VideoObject JSON-LD for the intro");
  ok(home.indexOf('id="gt-vlog-h"') > home.indexOf('id="game-tight"') && home.indexOf('id="gt-vlog-h"') < home.indexOf('class="dual"'), "home: Jungle Life Studio vlog sits in the Game Tight section, before the story rail");
  ok(/data-facade[^>]*data-video="YoFi5X-r-Cg"/.test(home) && /data-placement="game_tight"/.test(home) && /<h3 id="gt-vlog-h">Jungle Life Studio<\/h3>/.test(home), "home: vlog facade (YoFi5X-r-Cg) with heading");
  ok(/poster-jungle-life-vlog-1280\.jpg\?v=[0-9a-f]{8}/.test(home) && /<noscript><p class="small"><a href="https:\/\/www\.youtube\.com\/watch\?v=YoFi5X-r-Cg">Watch on YouTube<\/a>/.test(home), "video: cache-busted vlog poster + noscript watch link");
  ok(/"@type":"VideoObject",("@id":"[^"]+",)?"name":"Jungle Life Studio Vlog \| Game Tight \| Barber Rome \| Primo Leone \| LT \| Chris Cash \| DJ IDEA"[^<]*"embedUrl":"https:\/\/www\.youtube-nocookie\.com\/embed\/YoFi5X-r-Cg"/.test(home), "home: VideoObject JSON-LD for the studio vlog");
  const js = fs.readFileSync(path.join(DIST, "assets/js/site.js"), "utf8");
  ok(/IntersectionObserver/.test(js) && /BGM\.hold\(\)/.test(js) && /BGM\.release\(\)/.test(js) && /prefers-reduced-motion/.test(js), "js: intro uses IntersectionObserver + mix hold/release, respects reduced motion");
}

// background music loop (home)
{
  ok(/<span class="bgm__t">Show Mix<\/span>/.test(home) && /data-bgm-toggle[^>]*aria-label="Play Show Mix"/.test(home) && /<audio[^>]*title="Show Mix"/.test(home) && !/Rome Show/.test(home), "home: player labelled Show Mix (label, aria, audio title)");
  const a = (home.match(/<audio[^>]*data-bgm-audio[^>]*>/) || [""])[0];
  ok(/\sloop[\s>]/.test(a) && /preload="none"/.test(a) && !/\sautoplay/.test(a), "home: background <audio> has loop + preload=none (autoplay handled in JS)");
  const src = attr(a, "src") || "";
  const m = src.match(/\/assets\/audio\/([\w.-]+\.m4a)\?v=([0-9a-f]{8})$/);
  const f = m && path.join(DIST, "assets/audio", m[1]);
  ok(m && fs.existsSync(f) && crypto.createHash("sha1").update(fs.readFileSync(f)).digest("hex").slice(0, 8) === m[2] && src.startsWith(BASE + "/assets/audio/"), `home: audio src is versioned and exists (${src})`);
  ok(f && fs.existsSync(f) && fs.statSync(f).size < 14 * 1024 * 1024, "home: loop file < 14 MB");
  ok(/data-bgm-toggle[^>]*aria-label="Play /.test(home) && /data-bgm-mute[^>]*aria-label="Mute music"/.test(home) && /<aside class="bgm"[^>]*aria-label="Background music"/.test(home), "home: mini player has labelled play + mute buttons");
  const js = fs.readFileSync(path.join(DIST, "assets/js/site.js"), "utf8");
  ok(/GESTURES\s*=\s*\[[^\]]*"pointerup"[^\]]*"touchend"[^\]]*"keydown"/.test(js) && /\.catch\(function \(\) \{ arm\(\)/.test(js), "js: autoplay refusal falls back to first tap/click/key");
  ok(/localStorage\.setItem/.test(js) && /"br-bgm"/.test(js), "js: pause choice remembered");
  for (const rel of pages.map((f) => path.relative(DIST, f)).filter((r) => r !== "index.html")) ok(!/data-bgm/.test(fs.readFileSync(path.join(DIST, rel), "utf8")), `${rel}: no background player (home only)`);
}

// /shows/ — past performances (newest first), flyers, no ticket prices
{
  const shows = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/shows.json"), "utf8"));
  ok(Array.isArray(shows) && shows.length === 2, "shows.json: two past shows");
  ok(new Date(shows[0].start) > new Date(shows[1].start), "shows.json: newest first");
  ok(shows[0].title === "So Fresh Kickback III" && shows[0].presentedBy === "ThouWow Studio" && shows[0].role === "Performer" && shows[0].venue === "Carnalitos Customs" && shows[0].address === "905 Tennessee St, Vallejo, CA", "shows.json: So Fresh Kickback III details");
  ok(shows[1].title === "Big Bites in the Bay #2 Food Festival & Haunted House" && shows[1].presentedBy === "The Real Honesty Podcast & Noble Cinema Studios" && shows[1].role === "Special guest performer" && shows[1].address === "1509 Solano Ave, Vallejo, CA" && shows[1].allAges === true, "shows.json: Big Bites in the Bay #2 details");
  const html = fs.readFileSync(path.join(DIST, "shows/index.html"), "utf8");
  ok(/<link rel="canonical" href="[^"]*\/shows\/">/.test(html) && html.includes(`<link rel="canonical" href="${SITE_URL}/shows/"`), "shows: canonical is the site origin /shows/");
  ok(/<title>Past Shows &amp; Performances \| BarberRome \| Bay Area Rapper<\/title>/.test(html) && /meta name="description" content="Past shows and performances by BarberRome/.test(html), "shows: title + description");
  ok(html.includes(`<meta property="og:url" content="${SITE_URL}/shows/"`) && /og:title" content="Past Shows &amp; Performances \| BarberRome \| Bay Area Rapper"/.test(html), "shows: og tags");
  ok(/<h1[^>]*>Past shows<\/h1>/.test(html), "shows: one Past shows heading");
  const order = html.indexOf("So Fresh Kickback III") < html.indexOf("Big Bites in the Bay #2");
  ok(order && html.indexOf("So Fresh Kickback III") > 0, "shows: newest (Nov 14) listed first");
  ok(/<p class="eyebrow">Performer<\/p>/.test(html) && /<p class="eyebrow">Special guest performer<\/p>/.test(html), "shows: role lines");
  ok(/Presented by ThouWow Studio/.test(html) && /Presented by The Real Honesty Podcast &amp; Noble Cinema Studios/.test(html), "shows: presented-by lines");
  ok(/Carnalitos Customs, 905 Tennessee St, Vallejo, CA/.test(html) && /1509 Solano Ave, Vallejo, CA/.test(html) && /All ages/.test(html), "shows: venues and all-ages");
  ok(/Saturday, November 14, 2026/.test(html) && /7–10 PM/.test(html) && /Sunday, October 18, 2026/.test(html) && /3–7 PM/.test(html), "shows: dates and hours");
  ok(!/\$15|\$20|\$5|presale|at the door|buy ticket|tickets/i.test(html), "shows: no ticket prices or buy calls");
  ok(/data-lightbox data-full="[^"]*\/assets\/img\/flyer-so-fresh-kickback-iii-1080\.jpg\?v=[0-9a-f]{8}"/.test(html) && /data-full="[^"]*\/assets\/img\/flyer-big-bites-in-the-bay-2-941\.jpg\?v=[0-9a-f]{8}"/.test(html), "shows: flyers are cache-busted and open in the lightbox");
  for (const f of ["flyer-so-fresh-kickback-iii-400.jpg", "flyer-so-fresh-kickback-iii-1080.webp", "flyer-big-bites-in-the-bay-2-400.jpg", "flyer-big-bites-in-the-bay-2-941.webp"]) {
    ok(fs.existsSync(path.join(DIST, "assets/img", f)), `shows: ${f} shipped`);
  }
  const alts = [...html.matchAll(/alt="([^"]*)"/g)].map((m) => m[1]).join("\n");
  ok(/Flyer for So Fresh Kickback III/.test(alts) && /Flyer for Big Bites in the Bay #2/.test(alts) && !/\b(Primo|Leone|\bLT\b|Chris Cash)\b/.test(alts), "shows: flyer alt describes the flyer and only names BarberRome as a person");
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const events = [];
  const walk = (n) => { if (!n || typeof n !== "object") return; if (n["@type"] === "MusicEvent") events.push(n); Object.values(n).forEach((v) => Array.isArray(v) ? v.forEach(walk) : walk(v)); };
  ld.forEach(walk);
  ok(events.length === 2 && events[0].eventStatus === "https://schema.org/EventScheduled" && events[0].startDate === "2026-11-14T19:00:00-08:00" && events[1].startDate === "2026-10-18T15:00:00-07:00" && !events.some((e) => e.offers), "shows: two MusicEvents with past dates, EventScheduled, no offers");
  ok(/<a href="[^"]*\/shows\/"[^>]*>Shows<\/a>/.test(home) && /<a href="[^"]*\/shows\/">Shows<\/a>/.test(html), "nav + footer: Shows link on home and the shows page");
  ok(/<p class="shows-tease wrap"><a href="[^"]*\/shows\/">Past shows<\/a>/.test(home), "home: Past shows teaser links to /shows/");
  ok(/aria-current="page">Shows<\/a>/.test(html), "shows: nav marks Shows as the current page");
  ok(/\.shows-page\{padding-block:/.test(fs.readFileSync(path.join(DIST, "assets/css/site.css"), "utf8")) && !/\.shows-page\{padding:1\.2rem 0/.test(fs.readFileSync(path.join(DIST, "assets/css/site.css"), "utf8")), "css: shows page keeps the wrap horizontal gutter");
}

// About podcast interview (YouTube THVGbjcqNqw), Dec 18 2026
{
  const a0 = home.indexOf('<section class="sec bio" id="about"'), a1 = home.indexOf("</section>", a0);
  const about = home.slice(a0, a1), pod = home.indexOf('id="about-podcast"');
  ok(pod > home.indexOf('class="bio__tag"', a0) && pod < a1 && a1 < home.indexOf('id="game-tight"'), "home: podcast video sits inside About, under the bio tagline, before Game Tight");
  ok(/data-facade[^>]*data-video="THVGbjcqNqw"/.test(about) && /data-placement="about"/.test(about) && /<h3 id="about-pod-h">It Can(?:'|&#39;)t Be That Bad Podcast<\/h3>/.test(about), "home: About podcast facade (THVGbjcqNqw) with h3 heading");
  ok(/poster-podcast-icbtb-1280\.jpg\?v=[0-9a-f]{8}/.test(about) && /poster-podcast-icbtb-640\.webp/.test(about) && /<noscript><p class="small"><a href="https:\/\/www\.youtube\.com\/watch\?v=THVGbjcqNqw">Watch on YouTube<\/a>/.test(about), "home: cache-busted local podcast poster (jpg + webp) + noscript watch link");
  ok(/aria-label="Play video: Barber Rome - IV Barber Lounge, Fatherhood, Bay Area Culture &amp; Music \| It Can(?:'|&#39;)t Be That Bad Podcast"/.test(about), "home: podcast play button has an accessible name");
  ok(/"@type":"VideoObject","@id":"[^"]+#video-podcast-icbtb","name":"Barber Rome - IV Barber Lounge[^"]*"[^<]*"embedUrl":"https:\/\/www\.youtube-nocookie\.com\/embed\/THVGbjcqNqw"[^<]*"uploadDate":"2026-12-18T10:56:22-08:00","duration":"PT1H16M22S"/.test(home), "home: VideoObject JSON-LD for the podcast with YouTube uploadDate + duration");
  ok(/"@type":"ProfilePage"/.test(home) && /"@type":"WebSite"[^}]*"alternateName"/.test(home), "home: ProfilePage + WebSite alternateName in JSON-LD");
  for (const w of [640, 960, 1280]) for (const e of ["jpg", "webp"]) ok(fs.existsSync(path.join(DIST, `assets/img/poster-podcast-icbtb-${w}.${e}`)), `podcast poster ${w}.${e} shipped`);
}
// speed: every <img> has width/height; below-the-fold images lazy + async; LCP image fetchpriority=high
for (const f of pages) {
  const rel = "/" + path.relative(DIST, f);
  for (const tag of strip(fs.readFileSync(f, "utf8")).match(/<img\b[^>]*>/g) || []) {
    ok(/\swidth="\d+"/.test(tag) && /\sheight="\d+"/.test(tag), `${rel}: <img> missing width/height: ${tag.slice(0, 80)}`);
    ok(/decoding="async"/.test(tag) || /fetchpriority="high"/.test(tag), `${rel}: <img> missing decoding=async: ${tag.slice(0, 80)}`);
  }
}
{
  const imgs = strip(home).match(/<img\b[^>]*>/g) || [];
  const lazyAfterHero = imgs.slice(2);
  ok(lazyAfterHero.every((t) => /loading="lazy"/.test(t)), "home: every image after the hero/player art is lazy-loaded");
  ok(/fetchpriority="high"/.test(imgs[0]) && !/loading="lazy"/.test(imgs[0]), "home: hero LCP image is fetchpriority=high and not lazy");
  ok(/<link rel="preload" as="image"[^>]*hero-/.test(home), "home: hero image preloaded");
  const sm = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8");
  ok(/xmlns:video="http:\/\/www\.google\.com\/schemas\/sitemap-video\/1\.1"/.test(sm) && (sm.match(/<video:video>/g) || []).length === 3 && /embed\/THVGbjcqNqw/.test(sm), "sitemap: video entries for the 3 home videos incl. the podcast");
  ok(/<meta name="robots" content="index, follow, max-image-preview:large/.test(home) , "home: robots index,follow with large image previews");
  const priv = fs.readFileSync(path.join(DIST, "privacy/index.html"), "utf8");
  ok(/<meta name="description" content="How BarberRome handles/.test(priv), "privacy: page-specific meta description");
}

// page weight budget
const kb = (f) => fs.statSync(f).size / 1024;
ok(kb(path.join(DIST, "assets/js/site.js")) < 28, "site.js < 28 KB (uncompressed; ~8 KB gzipped)");
ok(kb(path.join(DIST, "assets/css/site.css")) < 40, "site.css < 40 KB");
const heroW = kb(path.join(DIST, "assets/img/hero-tall-640.webp"));
ok(heroW < 120, `hero mobile webp < 120 KB (${heroW.toFixed(0)} KB)`);

console.log(`\n${passes} checks passed, ${fails} failed.`);
if (site.siteUrl === null && !process.env.SITE_URL) console.log("note: siteUrl not configured — canonical URLs point at the fallback host (see RELEASE-CHECKLIST.md).");
process.exit(fails ? 1 : 0);
