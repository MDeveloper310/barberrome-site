#!/usr/bin/env node
// BarberRome static site builder. Zero dependencies (Node 18+).
//   node scripts/build.mjs            -> dist/
//   SITE_URL=https://yourdomain.com node scripts/build.mjs
//   DRAFT=1 node scripts/build.mjs    -> shows "missing content" notes on the pages
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const OUT = path.join(ROOT, process.env.OUT_DIR || "dist");
const site = JSON.parse(fs.readFileSync(path.join(SRC, "data/site.json"), "utf8"));
const tracks = JSON.parse(fs.readFileSync(path.join(SRC, "data/tracks.json"), "utf8"));
const shows = JSON.parse(fs.readFileSync(path.join(SRC, "data/shows.json"), "utf8"));
const DRAFT = !!process.env.DRAFT;

// ---- site URL: never invent a domain --------------------------------------
let SITE_URL = (process.env.SITE_URL || site.siteUrl || process.env.URL || "http://localhost:8080").replace(/\/+$/, "");
if (/localhost/.test(SITE_URL)) console.warn("⚠  SITE_URL not set — canonical/OG/sitemap URLs use " + SITE_URL + ". Set SITE_URL or site.json siteUrl before launch.");
const abs = (p) => SITE_URL + p;                       // absolute URL (canonical, OG, sitemap)
const B = new URL(SITE_URL).pathname.replace(/\/+$/, ""); // base path, e.g. "/barberrome-site" on GitHub Pages, "" at a domain root
// Forms: "netlify" (default) | "function" | "disabled" (static hosts with no backend, e.g. GitHub Pages)
const FORMS = process.env.FORMS_MODE || site.forms.mode;
const FORMS_ON = FORMS !== "disabled";
const FS = FORMS === "formsubmit";
if (process.env.FORMSUBMIT_ENDPOINT) site.forms.formsubmitEndpoint = process.env.FORMSUBMIT_ENDPOINT;
if (FS && !site.forms.formsubmitEndpoint) throw new Error("FORMS_MODE=formsubmit needs forms.formsubmitEndpoint in site.json");
// Per-host form wiring. Field names (email, phone, consent, name, …) are the same everywhere.
function formWiring(name, subject) {
  const next = abs(`/${name === "join" ? "join" : "booking"}/thanks/`);
  if (FS) return {
    attrs: `method="POST" action="${esc(site.forms.formsubmitEndpoint)}"`,
    hidden: `<input type="hidden" name="_subject" value="${esc(subject)}">
  <input type="hidden" name="_next" value="${esc(next)}">
  <input type="hidden" name="_template" value="table">
  <input type="hidden" name="form" value="${name}">
  <p class="hp"><label>Leave this empty <input name="_honey" tabindex="-1" autocomplete="off"></label></p>`,
    note: `<p class="small muted" style="margin:0">Sent by email through FormSubmit (formsubmit.co), which may show a quick spam check. <a href="${B}/privacy/">Privacy</a>${site.forms.formsubmitActive ? "" : `<br><strong>Email delivery is still being switched on.</strong> If you don’t hear back, DM <a href="${esc(L.instagram)}" target="_blank" rel="noopener">${esc(L.instagramHandle)}</a>.`}</p>`
  };
  return {
    attrs: `method="POST" action="${B}/${name === "join" ? "join" : "booking"}/thanks/" data-netlify="true" netlify-honeypot="bot-field"`,
    hidden: `<input type="hidden" name="form-name" value="${name}">
  <p class="hp"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>`,
    note: ""
  };
}

// ---- helpers ----------------------------------------------------------------
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const year = (iso) => iso.slice(0, 4);
const L = site.links;
const ytWatch = (id) => `https://www.youtube.com/watch?v=${id}`;
const ytMusic = (id) => `https://music.youtube.com/watch?v=${id}`;
const lead = tracks.find((t) => t.slug === site.leadTrack) || tracks[0];
const featLine = (t) => (t.feat ? `feat. ${t.feat}` : "");
const metaLine = (t) => [featLine(t), year(t.released)].filter(Boolean).join(" · ");
const hookLine = (t) => t.hook || null;
const draft = (msg) => (DRAFT ? `<p class="draft-note">DRAFT · ${esc(msg)}</p>` : "");

function hashFile(rel) {
  const buf = fs.readFileSync(path.join(SRC, rel));
  return crypto.createHash("sha1").update(buf).digest("hex").slice(0, 8);
}
const CSS_V = hashFile("assets/css/site.css");
const JS_V = hashFile("assets/js/site.js");
const analytics = fs.readFileSync(path.join(SRC, "partials/analytics.html"), "utf8").trim();

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l13-7.5z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.2 5.3 19.9 12l-6.7 6.7-1.4-1.4 4.3-4.3H4v-2h12.1l-4.3-4.3z"/></svg>',
  ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 4h6v6h-2V7.4l-7.3 7.3-1.4-1.4L16.6 6H14zM5 6h6v2H6v10h10v-5h2v7H4V6z"/></svg>'
};

// <picture> with webp + jpg fallback
function pic(base, widths, alt, { sizes = "100vw", lazy = true, cls = "", w, h, priority = false } = {}) {
  const set = (ext) => widths.map((x) => `${B}/assets/img/${base}-${x}.${ext} ${x}w`).join(", ");
  const largest = widths[widths.length - 1];
  return `<picture><source type="image/webp" srcset="${set("webp")}" sizes="${sizes}"><img src="${B}/assets/img/${base}-${largest}.jpg" srcset="${set("jpg")}" sizes="${sizes}" alt="${esc(alt)}"${cls ? ` class="${cls}"` : ""}${w ? ` width="${w}" height="${h}"` : ""} decoding="async"${lazy ? ' loading="lazy" fetchpriority="low"' : ""}${priority ? ' fetchpriority="high"' : ""}></picture>`;
}
const tileWidths = [360, 720];
const posterWidths = (t) => (t.poster.w === 1280 ? [640, 960, 1280] : t.poster.w === 960 ? [640, 960] : [640]);

// streaming link list. Per-track Spotify/Tidal URLs aren't supplied yet, so those
// buttons go to the artist page and say so ("artist page").
function streamItems(t) {
  return [
    { label: "Spotify", p: "spotify", href: t && t.spotify ? t.spotify : L.spotify, artist: !(t && t.spotify) },
    { label: "Apple Music", p: "apple_music", href: t ? t.appleMusic : L.appleMusic, artist: !t },
    { label: "Tidal", p: "tidal", href: t && t.tidal ? t.tidal : L.tidal, artist: !(t && t.tidal) },
    { label: "YouTube", p: "youtube", href: t ? ytWatch(t.video.id) : L.youtube, artist: !t },
    { label: "YouTube Music", p: "youtube_music", href: t ? ytMusic(t.youtubeMusicId) : L.youtubeMusic, artist: !t }
  ].filter((i) => i.href);
}
function streamLinks(t, placement, cls = "", { sub = "fallback" } = {}) {
  return streamItems(t).map((i) => {
    // sub: "fallback" = mark only artist-page fallbacks on track links; "always" = label every destination; "none"
    let note = "";
    if (sub === "always") note = i.artist ? "Artist page" : esc(t.title);
    else if (sub === "fallback" && t && i.artist) note = "artist page";
    const noteHtml = note ? ` <small class="dest">${note}</small>` : "";
    const aria = t && i.artist ? ` aria-label="${i.label}: BarberRome artist page"` : "";
    return `<a${cls ? ` class="${cls}"` : ""} href="${esc(i.href)}" target="_blank" rel="noopener"${aria} data-track="stream_click" data-platform="${i.p}"${t ? ` data-track-slug="${t.slug}"` : ""}${i.artist ? ' data-dest="artist"' : ""} data-placement="${placement}">${i.label}${noteHtml}${cls.includes("btn") ? ICON.ext : ""}</a>`;
  });
}

// ---- forms -----------------------------------------------------------------
// Shown instead of a form when FORMS_MODE=disabled. No form element, so nothing can
// "submit" and nothing pretends to be captured.
function formsOff(kind) {
  const ig = `<a class="btn btn--ghost" href="${esc(L.instagram)}" target="_blank" rel="noopener" data-track="social_click" data-platform="instagram" data-placement="${kind}_fallback">DM ${esc(L.instagramHandle)} on Instagram ${ICON.ext}</a>`;
  const subject = kind === "join" ? "Add me to the BarberRome list" : "Booking inquiry: BarberRome";
  const mail = site.contact.email
    ? `<a class="btn btn--ghost" href="mailto:${esc(site.contact.email)}?subject=${encodeURIComponent(subject)}" data-track="email_click" data-placement="${kind}_fallback">Email ${esc(site.contact.email)}</a>`
    : "";
  const msg = kind === "join"
    ? `Signups aren’t open on this site yet. ${site.contact.email ? "Email me to get on the list, or follow" : "Follow"} me on Instagram for new drops.`
    : `Booking requests aren’t taken through this site yet. ${site.contact.email ? "Email me or send" : "Send"} a DM on Instagram with what you need.`;
  return `<div class="form form--card forms-off" data-forms-off="${kind}"><p style="margin:0">${msg}</p>${mail}${ig}</div>`;
}

function joinForm(placement, { compact = false, idp = placement } = {}) {
  if (!FORMS_ON) return formsOff("join");
  const w = formWiring("join", "BarberRome list signup");
  return `<form class="form${compact ? " form--card" : ""}" name="join" ${w.attrs} data-form="join" aria-label="Join the BarberRome list">
  ${w.hidden}
  <input type="hidden" name="placement" value="${esc(placement)}">
  <div class="row2">
    <div class="field"><label for="${idp}-email">Email</label><input id="${idp}-email" type="email" name="email" autocomplete="email" inputmode="email" placeholder="you@email.com" required></div>
    <div class="field"><label for="${idp}-phone">Phone <span class="muted">(for texts)</span></label><input id="${idp}-phone" type="tel" name="phone" autocomplete="tel" inputmode="tel" placeholder="(707) 555-0123"></div>
  </div>
  <label class="check"><input type="checkbox" name="consent" value="yes" required> <span>Yes — send me BarberRome updates by email, and by text if I added a number. Msg &amp; data rates may apply. Reply STOP to stop texts, unsubscribe any time. <a href="${B}/privacy/">Privacy</a></span></label>
  ${w.note}
  <button class="btn btn--solid-gold" type="submit">Join the list</button>
  <p class="status small" data-status role="status" aria-live="polite"></p>
</form>`;
}

function bookingForm() {
  if (!FORMS_ON) return formsOff("booking");
  const w = formWiring("booking", "BarberRome booking inquiry");
  return `<form class="form form--card" name="booking" ${w.attrs} data-form="booking" aria-label="Booking inquiry">
  ${w.hidden}
  <div class="row2">
    <div class="field"><label for="bk-name">Name</label><input id="bk-name" name="name" autocomplete="name" required></div>
    <div class="field"><label for="bk-type">What for</label><select id="bk-type" name="inquiry" required><option value="">Pick one</option><option>Show / performance</option><option>Feature or studio session</option><option>Haircut</option><option>Press / interview</option><option>Other</option></select></div>
  </div>
  <div class="row2">
    <div class="field"><label for="bk-email">Email</label><input id="bk-email" type="email" name="email" autocomplete="email" required></div>
    <div class="field"><label for="bk-phone">Phone <span class="muted">(optional)</span></label><input id="bk-phone" type="tel" name="phone" autocomplete="tel"></div>
  </div>
  <div class="field"><label for="bk-date">Date <span class="muted">(if there is one)</span></label><input id="bk-date" type="date" name="date"></div>
  <div class="field"><label for="bk-msg">Details</label><textarea id="bk-msg" name="message" required placeholder="Where, when, what you need."></textarea></div>
  ${w.note}
  <button class="btn" type="submit">Send inquiry</button>
  <p class="status small" data-status role="status" aria-live="polite"></p>
</form>`;
}

// ---- layout ------------------------------------------------------------------
function layout({ pathName, title, description, body, ogImage, ogType = "website", jsonld = [], noindex = false, preload = "", active = "" }) {
  const canonical = abs(pathName);
  const img = ogImage || { url: "/assets/img/og-barberrome.jpg", w: 1200, h: 630, alt: "BarberRome beside the 5.0 convertible" };
  const cfg = {
    formsMode: FORMS, basePath: B, joinFunction: site.forms.joinFunction, bookingFunction: site.forms.bookingFunction,
    rewardUrl: site.reward.url, rewardLabel: site.reward.label, instagramHandle: L.instagramHandle
  };
  const nav = [["Music", "/#music"], ["Shows", "/shows/"], ["Chair to Mic", "/#chair-to-mic"], ["About", "/#about"], ["Join", "/#join"], ["Book", "/#book"]];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="${noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"}">\n<meta name="theme-color" content="#ffffff">
<meta property="og:site_name" content="BarberRome">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${abs(img.url)}">
${abs(img.url).startsWith("https:") ? `<meta property="og:image:secure_url" content="${abs(img.url)}">\n` : ""}<meta property="og:image:type" content="image/${/\.png(\?|$)/.test(img.url) ? "png" : "jpeg"}">
<meta property="og:image:width" content="${img.w}">
<meta property="og:image:height" content="${img.h}">
<meta property="og:image:alt" content="${esc(img.alt)}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${abs(img.url)}">
<meta name="twitter:image:alt" content="${esc(img.alt)}">
<link rel="icon" href="${B}/assets/favicon.svg" type="image/svg+xml">
<link rel="preload" href="${B}/assets/fonts/archivo-expanded-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${B}/assets/fonts/barlow-condensed-800.woff2" as="font" type="font/woff2" crossorigin>
${preload}<link rel="stylesheet" href="${B}/assets/css/site.css?v=${CSS_V}">
<script>document.documentElement.className+=" js";window.BR_CONFIG=${JSON.stringify(cfg)};</script>
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join("\n")}
${analytics}
</head>
<body${DRAFT ? ' class="draft"' : ""}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap top__in">
    <a class="mark" href="${B}/" aria-label="BarberRome home">Barber<b>ROME</b></a>
    <nav class="nav" aria-label="Main">
      ${nav.map(([l, h], i) => `<a href="${B}${h}"${i > 2 ? ' class="hide-sm"' : ""}${active === l ? ' aria-current="page"' : ""}>${l}</a>`).join("\n      ")}
    </nav>
    <a class="btn btn--sm" href="${B}/#listen" data-stream-open data-placement="header">Stream</a>
  </div>
</header>
<main id="main">
${body}
</main>
${footer()}
${streamSheet()}
<script src="${B}/assets/js/site.js?v=${JS_V}" defer></script>
</body>
</html>
`;
}

function streamSheet() {
  return `<div class="scrim" aria-hidden="true"></div>
<div class="sheet" id="stream-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" hidden>
  <button class="sheet__close" type="button" data-sheet-close>Close</button>
  <p class="eyebrow">Stream</p>
  <h2 id="sheet-title">${esc(lead.title)}</h2>
  <p class="muted small">Pick where you listen. Opens in the app if you have it.</p>
  <ul class="sheet__list">
    ${streamLinks(lead, "stream_sheet", "", { sub: "always" }).map((a) => `<li>${a}</li>`).join("\n    ")}
  </ul>
  <p class="small muted" style="margin:1rem 0 0">Full catalog: ${streamItems(null).filter((i) => i.p !== "youtube").map((i) => `<a href="${esc(i.href)}" target="_blank" rel="noopener" data-track="stream_click" data-platform="${i.p}" data-placement="stream_sheet_artist">${i.label}</a>`).join(" · ")}</p>
</div>`;
}

function footer() {
  return `<footer class="foot" id="listen">
  <div class="wrap foot__grid">
    <div>
      <p class="eyebrow">SF → Vallejo</p>
      <h2>Bay made.</h2>
      <div class="route">
        <figure>${pic("loc-sf", [320, 540], "A man in a black beanie and a red-and-white jacket stands under the Taylor St and Market St signs in San Francisco, a traffic light and tall old buildings behind him.", { sizes: "40vw", w: 320, h: 400 })}<figcaption>SF<small>Taylor &amp; Market</small></figcaption></figure>
        <span class="route__arrow" aria-hidden="true">→</span>
        <figure>${pic("loc-vallejo", [320], "Close-up of red clippers and a red comb working a client's fade.", { sizes: "40vw", w: 320, h: 400 })}<figcaption>Vallejo<small>In the shop</small></figcaption></figure>
      </div>
      <div class="linkcols">
        <div><h3>Listen</h3><ul>${streamLinks(null, "footer").map((a) => `<li>${a}</li>`).join("")}</ul></div>
        <div><h3>Follow</h3><ul>
          <li><a href="${B}/shows/">Shows</a></li>
          <li><a href="${B}/#flowst8">FLOWST8</a></li>
          <li><a href="${esc(L.instagram)}" target="_blank" rel="noopener" data-track="social_click" data-platform="instagram" data-placement="footer">Instagram ${esc(L.instagramHandle)}</a></li>
          <li><a href="${esc(L.youtube)}" target="_blank" rel="noopener" data-track="social_click" data-platform="youtube" data-placement="footer">YouTube</a></li>
        </ul></div>
      </div>
    </div>
    <div id="book">
      <p class="eyebrow">Booking</p>
      <h2>Shows, features, cuts.</h2>
      <p class="muted" style="margin:.7rem 0 1rem">${!FORMS_ON ? "Shows, features, haircuts." : `Tell me what you need. ${site.contact.email ? `Or email <a href="mailto:${esc(site.contact.email)}">${esc(site.contact.email)}</a>.` : `Or DM <a href="${esc(L.instagram)}" target="_blank" rel="noopener">${esc(L.instagramHandle)}</a>.`}`}</p>
      ${draft("contact.email / shop name not set in site.json — booking form + Instagram only.")}
      ${bookingForm()}
    </div>
  </div>
  <div class="wrap legal">
    <span>© ${new Date().getFullYear()} BarberRome</span>
    <a href="${B}/privacy/">Privacy</a>
    <span>Images: stills from BarberROME's own videos, and show flyers.</span>
  </div>
</footer>`;
}

// ---- JSON-LD -------------------------------------------------------------------
const sameAs = [L.instagram, L.spotify, L.appleMusic, L.tidal, L.youtube, L.youtubeMusic].filter(Boolean);
const placeVallejo = { "@type": "Place", name: "Vallejo, CA", address: { "@type": "PostalAddress", addressLocality: "Vallejo", addressRegion: "CA", addressCountry: "US" } };
const placeSF = { "@type": "Place", name: "San Francisco, CA", address: { "@type": "PostalAddress", addressLocality: "San Francisco", addressRegion: "CA", addressCountry: "US" } };
const recording = (t) => ({
  "@type": "MusicRecording", "@id": abs(`/tracks/${t.slug}/#recording`), name: t.title, url: abs(`/tracks/${t.slug}/`),
  datePublished: t.released, byArtist: { "@id": abs("/#artist") }, genre: site.genre[0],
  sameAs: [t.appleMusic, ytWatch(t.video.id), t.spotify, t.tidal].filter(Boolean)
});
const homePageLd = {
  "@type": "ProfilePage", "@id": abs("/#webpage"), url: abs("/"), name: site.title, description: site.description,
  isPartOf: { "@id": abs("/#website") }, about: { "@id": abs("/#person") }, mainEntity: { "@id": abs("/#person") },
  primaryImageOfPage: abs("/assets/img/og-barberrome.jpg"), inLanguage: "en-US"
};
const artistLd = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": abs("/#website"), url: abs("/"), name: "BarberRome", alternateName: site.alternateNames, inLanguage: "en-US", publisher: { "@id": abs("/#artist") } },
    {
      "@type": "MusicGroup", "@id": abs("/#artist"), name: site.artistName, alternateName: site.alternateNames,
      url: abs("/"), image: abs("/assets/img/og-barberrome.jpg"), description: site.description,
      genre: site.genre, foundingLocation: placeSF, location: [placeVallejo, placeSF], sameAs,
      member: { "@id": abs("/#person") }, track: tracks.map(recording)
    },
    {
      "@type": "Person", "@id": abs("/#person"), name: site.artistName, alternateName: site.alternateNames,
      jobTitle: ["Rapper", "Barber"], homeLocation: placeVallejo, url: abs("/"), sameAs
    }
  ]
};

// ---- home page ------------------------------------------------------------------
function heroPlayer() {
  return `<div class="player" data-player-root>
  <div class="player__head">
    ${pic(`tile-${lead.slug}`, [360], "", { sizes: "64px", lazy: false, cls: "player__art", w: 64, h: 64 })}
    <div class="player__meta">
      <p class="player__label">Lead track</p>
      <p class="player__title">${esc(lead.title)}</p>
      <p class="player__sub">${esc(metaLine(lead))}${lead.credits[0] ? " · " + esc(lead.credits[0]) : ""}</p>
    </div>
    <a class="playbtn" href="${B}/tracks/${lead.slug}/" data-play data-video="${lead.video.id}" data-title="${esc(lead.title)}" data-track-slug="${lead.slug}" data-placement="hero" aria-label="Play ${esc(lead.title)}">${ICON.play}</a>
  </div>
  <div class="player__screen" data-screen></div>
  <div class="player__foot">
    <span class="wave" aria-hidden="true">${"<i></i>".repeat(10)}</span>
    <span class="small muted" data-state-label>Tap play — sound starts when you do.</span>
  </div>
</div>`;
}

function tile(t, i) {
  const hook = hookLine(t);
  const sub = [featLine(t), t.credits[0]].filter(Boolean)[0] || `Out ${fmtDate(t.released)}`;
  return `<li data-tile id="tile-${t.slug}">
  <article class="tile" data-player-root aria-labelledby="t-${t.slug}">
    <div class="tile__top">
    <figure class="tile__fig">${pic(t.tile.img, tileWidths, t.tile.alt, { sizes: i === 0 ? "(min-width:900px) 50vw, 100vw" : "(min-width:900px) 33vw, 50vw", w: 720, h: 720 })}</figure>
    ${t.slug === lead.slug ? '<span class="tile__badge">Lead track</span>' : ""}
    <div class="tile__body">
      <div class="tile__txt">
        <h3 class="tile__title" id="t-${t.slug}"><a href="${B}/tracks/${t.slug}/" style="text-decoration:none">${esc(t.title)}</a></h3>
        <p class="tile__meta">${esc(metaLine(t))}</p>
        <p class="tile__hook">${hook ? `“${esc(hook)}”` : esc(sub)}</p>
      </div>
      <button class="playbtn" type="button" hidden data-expand aria-expanded="false" aria-controls="panel-${t.slug}" data-video="${t.video.id}" data-title="${esc(t.title)}" data-track-slug="${t.slug}" aria-label="Play ${esc(t.title)} here">${ICON.play}</button>
    </div>
    </div>
    <div class="tile__panel" id="panel-${t.slug}" hidden>
      <div class="tile__screen" data-screen></div>
      ${hook ? `<p class="tile__hook" style="max-height:none;opacity:1">“${esc(hook)}”</p>` : ""}
      <div class="tile__actions">
        <span class="wave" aria-hidden="true">${"<i></i>".repeat(10)}</span>
        <span class="links">${streamLinks(t, "grid").join("")}</span>
        <a class="btn btn--sm btn--ghost tile__deep" href="${B}/tracks/${t.slug}/" data-track="track_page_open" data-track-slug="${t.slug}">Track page ${ICON.arrow}</a>
      </div>
    </div>
  </article>
</li>`;
}

const CARDS = [
  { step: "01", h: "The chair", p: "I picked up clippers at 11. Been cutting ever since.", img: "card-chair", widths: [400, 640], alt: "BarberRome cutting a young client's hair outdoors", cap: "IV Barber Lounge" },
  { step: "02", h: "SF → Vallejo", p: "San Francisco raised me. Vallejo is home now.", img: "card-roots", widths: [400, 640], alt: "A man in a black beanie and a red-and-white jacket stands under the Taylor St and Market St signs in San Francisco, a traffic light and tall old buildings behind him.", cap: "Taylor & Market, SF" },
  { step: "03", h: "First releases", p: "TOP DOWN came out August 2025. BAY PLAY followed that November.", img: "card-releases", widths: [400, 640], alt: "A man in a black bucket hat, sunglasses and a puffer jacket stands under angled neon light tubes on a dark video set.", cap: "TOP DOWN video shoot" },
  { step: "04", h: "Opened for 4-Tay", p: "I opened for Rappin’ 4-Tay.", img: "card-stage", widths: [400, 640], alt: "A performer in a red cap and red jacket raps into a handheld mic on a dim stage at NorthStar Studio in Vallejo.", cap: "Pictured: NorthStar Studio, Vallejo" },
  { step: "05", h: "Now", p: "PLAYAH WAY, FUNKY FLOW, DOMINAMOR. Still cutting. Still recording.", img: "card-now", widths: [400, 640], alt: "A man in an SF cap and black track jacket talks to the camera outside the Jungle Life studio, its green 1804 sign and painted gorilla behind him.", cap: "PLAYAH WAY video" }
];

// background loop (home page): <audio loop>, autoplay attempt + first-gesture fallback in site.js
function bgm() {
  const a = site.backgroundAudio;
  if (!a || !a.src) return "";
  return `
<aside class="bgm" data-bgm aria-label="Background music">
  <audio data-bgm-audio loop preload="none" title="${esc(a.title)}" src="${B}${a.src}"></audio>
  <button type="button" class="bgm__play" data-bgm-toggle aria-pressed="false" aria-label="Play ${esc(a.title)}">
    <svg class="i-play" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l13-7.5z"/></svg><svg class="i-pause" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>
  </button>
  <span class="bgm__txt"><span class="bgm__k" data-bgm-status>Tap to play</span><span class="bgm__t">${esc(a.title)}</span></span>
  <span class="bgm__eq" aria-hidden="true"><i></i><i></i><i></i></span>
  <button type="button" class="bgm__mute" data-bgm-mute aria-pressed="false" aria-label="Mute music">
    <svg class="i-vol" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg><svg class="i-mute" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9zm11.3-.7 1.4-1.4L19 9.2l2.3-2.3 1.4 1.4L20.4 10.6l2.3 2.3-1.4 1.4L19 12l-2.3 2.3-1.4-1.4 2.3-2.3z"/></svg>
  </button>
</aside>`;
}

// Game Tight intro (owner's Instagram intro, supplied Nov 18 2026) — sits right under the bio.
// site.js plays it when scrolled into view and hands the Show Mix off (pause, then resume if it was on).
const GT = { src: "/assets/video/game-tight.mp4", poster: "/assets/img/game-tight-poster.jpg", title: "Game Tight intro", dur: "0:59", iso: "PT59S" };
// Jungle Life Studio vlog (YouTube YoFi5X-r-Cg) — Game Tight session. Facade loads the privacy-enhanced embed on tap (site rule: no static iframes).
const GT_VLOG = {
  id: "YoFi5X-r-Cg",
  title: "Jungle Life Studio vlog",
  label: "Jungle Life Studio Vlog | Game Tight",
  poster: "poster-jungle-life-vlog",
  alt: "A man in a black 49ers jersey and a dark cap talks with his hands in a dim studio, a black brick wall behind him.",
  uploadDate: "2026-11-27T19:01:02-08:00", // YouTube upload date
  duration: "PT3M35S" // 215 s on YouTube
};
// It Can't Be That Bad Podcast interview (YouTube THVGbjcqNqw, published 2026-12-18) — sits under the About bio.
// Same tap-to-play facade as the Jungle Life Studio vlog: no YouTube iframe/JS until the visitor taps play.
const PODCAST = {
  id: "THVGbjcqNqw",
  title: "Barber Rome - IV Barber Lounge, Fatherhood, Bay Area Culture & Music | It Can't Be That Bad Podcast",
  short: "It Can't Be That Bad Podcast",
  channel: "It Can’t Be That Bad",
  channelUrl: "https://www.youtube.com/@icbtbpodcast",
  poster: "poster-podcast-icbtb",
  alt: "BarberRome in a backwards black cap and a podcast host in clear glasses and a black cap smile at their microphones in front of a red It Can't Be That Bad backdrop, with BARBER ROME in big white letters across the bottom.",
  uploadDate: "2026-12-18T10:56:22-08:00",
  duration: "PT1H16M22S" // 4582 s on YouTube
};
function aboutPodcast() {
  return `<div class="wrap bio__pod" id="about-podcast">
    <div class="bio__pod-head">
      <p class="eyebrow">Podcast interview</p>
      <h3 id="about-pod-h">${esc(PODCAST.short)}</h3>
      <p>Barber Rome on ${esc(PODCAST.channel)}: IV Barber Lounge, fatherhood, Bay Area culture and music. Tap to play.</p>
    </div>
    <figure class="bio__pod-player" data-player-root>
      <div class="facade-box">
        <button class="facade" type="button" data-facade data-video="${PODCAST.id}" data-title="${esc(PODCAST.title)}" data-placement="about" aria-label="Play video: ${esc(PODCAST.title)}">
          ${pic(PODCAST.poster, [640, 960, 1280], PODCAST.alt, { sizes: "(min-width:900px) 55vw, 100vw", lazy: true, w: 1280, h: 720 })}
          <span class="facade__btn" aria-hidden="true">${ICON.play}</span>
          <span class="facade__lbl">Podcast interview</span>
        </button>
      </div>
      <figcaption>${esc(PODCAST.title)} · <a href="${esc(PODCAST.channelUrl)}" target="_blank" rel="noopener">${esc(PODCAST.channel)}</a> on YouTube</figcaption>
      <noscript><p class="small"><a href="${ytWatch(PODCAST.id)}">Watch on YouTube</a></p></noscript>
    </figure>
  </div>`;
}

function gameTight() {
  return `<section class="sec gt" id="game-tight" aria-labelledby="gt-h">
  <div class="wrap gt__in">
    <div class="gt__head">
      <p class="eyebrow">Intro</p>
      <h2 id="gt-h">Game Tight</h2>
      <p class="gt__drop"><span class="gt__date">Game Tight drops 11/27.</span> <span class="gt__credit">BarberRome ft. Primo Leone &amp; LT</span></p>
    </div>
    <figure class="gt__fig" data-gt>
      <div class="gt__frame">
        <video data-gt-video controls playsinline preload="metadata" width="720" height="1280" poster="${B}${GT.poster}" title="${GT.title} by BarberRome" aria-label="${GT.title} video by BarberRome (${GT.dur})">
          <source src="${B}${GT.src}" type="video/mp4">
          <a href="${B}${GT.src}">Watch the ${GT.title} (MP4)</a>
        </video>
        <button type="button" class="gt__sound" data-gt-sound hidden aria-label="Turn on sound for the ${GT.title}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>Tap for sound</button>
      </div>
      <figcaption>${GT.title} · ${GT.dur}</figcaption>
    </figure>
  </div>
  <div class="wrap gt__vlog">
    <div class="gt__vlog-head">
      <p class="eyebrow">Studio vlog</p>
      <h3 id="gt-vlog-h">Jungle Life Studio</h3>
      <p>Game Tight session with Primo Leone, LT, Chris Cash and DJ IDEA.</p>
    </div>
    <div class="gt__vlog-player" data-player-root>
      <div class="facade-box">
        <button class="facade" type="button" data-facade data-video="${GT_VLOG.id}" data-title="${esc(GT_VLOG.label)}" data-placement="game_tight" aria-label="Play video: ${esc(GT_VLOG.title)}">
          ${pic(GT_VLOG.poster, [640, 960, 1280], GT_VLOG.alt, { sizes: "(min-width:900px) 55vw, 100vw", lazy: true, w: 1280, h: 720 })}
          <span class="facade__btn" aria-hidden="true">${ICON.play}</span>
          <span class="facade__lbl">${esc(GT_VLOG.title)}</span>
        </button>
      </div>
      <noscript><p class="small"><a href="${ytWatch(GT_VLOG.id)}">Watch on YouTube</a></p></noscript>
    </div>
  </div>
</section>`;
}

function home() {
  const preload = `<link rel="preload" as="image" type="image/webp" media="(max-width: 699px)" imagesrcset="${B}/assets/img/hero-tall-480.webp 480w, ${B}/assets/img/hero-tall-640.webp 640w" imagesizes="100vw">
<link rel="preload" as="image" type="image/webp" media="(min-width: 700px)" imagesrcset="${B}/assets/img/hero-wide-960.webp 960w, ${B}/assets/img/hero-wide-1280.webp 1280w, ${B}/assets/img/hero-wide-1920.webp 1920w" imagesizes="100vw">
`;
  const heroMedia = site.hero.loopVideo
    ? `<video autoplay muted loop playsinline preload="metadata" poster="${B}/assets/img/hero-wide-1280.jpg" aria-hidden="true"><source src="${esc(site.hero.loopVideo)}" type="video/mp4"></video>`
    : `<picture>
      <source media="(max-width: 699px)" type="image/webp" srcset="${B}/assets/img/hero-tall-480.webp 480w, ${B}/assets/img/hero-tall-640.webp 640w" sizes="100vw">
      <source media="(max-width: 699px)" srcset="${B}/assets/img/hero-tall-480.jpg 480w, ${B}/assets/img/hero-tall-640.jpg 640w" sizes="100vw">
      <source type="image/webp" srcset="${B}/assets/img/hero-wide-640.webp 640w, ${B}/assets/img/hero-wide-960.webp 960w, ${B}/assets/img/hero-wide-1280.webp 1280w, ${B}/assets/img/hero-wide-1920.webp 1920w" sizes="100vw">
      <img src="${B}/assets/img/hero-wide-1280.jpg" srcset="${B}/assets/img/hero-wide-640.jpg 640w, ${B}/assets/img/hero-wide-960.jpg 960w, ${B}/assets/img/hero-wide-1280.jpg 1280w, ${B}/assets/img/hero-wide-1920.jpg 1920w" sizes="100vw" width="1280" height="720" fetchpriority="high" alt="A black Mustang 5.0 convertible with a red top and gold wire wheels. On phones: BarberRome crouching beside his 5.0 convertible.">
    </picture>`;
  const body = `
<section class="hero" aria-labelledby="h1">
  <div class="hero__media">${heroMedia}</div>
  <p class="hero__cap" aria-hidden="true"><span class="cap-wide">${esc(site.hero.stillCaption)}</span><span class="cap-tall">${esc(site.hero.stillCaptionMobile)}</span></p>
  <div class="wrap hero__in">
    <div class="hero__grid">
      <div>
        <p class="eyebrow">Bay Area hip-hop</p>
        <h1 class="wordmark" id="h1"><span>Barber</span><span class="rome">ROME</span></h1>
        <ul class="ident" aria-label="About">
          <li>Barber since 11</li><li>Rapper</li><li>SF <span class="arrow" aria-hidden="true">→</span><span class="visually-hidden">to</span> Vallejo</li>
        </ul>
        <div class="ctas">
          <a class="btn" href="#listen" data-stream-open data-placement="hero">${ICON.play} Stream</a>
          <a class="btn btn--gold" href="#join" data-join-open="hero-join" data-track="join_cta" data-placement="hero">Join the list</a>
        </div>
        <div class="quickjoin" id="hero-join" hidden>
          ${joinForm("hero", { compact: true })}
        </div>
      </div>
      ${heroPlayer()}
    </div>
  </div>
</section>

<section class="fs fs--intro" id="flowst8" aria-labelledby="fs-h">
  <div class="wrap fs__in">
    <div class="fs__copy">
      <p class="fs__hier"><span class="fs__brand">Barber<b>ROME</b></span><span class="fs__presents">Presents</span><span class="fs__coll">FLOWST8 Signature Collection</span></p>
      <h2 class="fs__title" id="fs-h">Create your own state.</h2>
      <p class="fs__lede">An expression of movement, creativity and individuality. FLOWST8 is the signature pattern of BarberRome.</p>
      <ul class="fs__motto" aria-label="Brand motto"><li>Inspire</li><li>Represent</li><li>Legacy</li></ul>
      <p class="fs__ident">Barber. Artist. Entrepreneur. Visionary.</p>
      <a class="fs__more" href="#flowst8-collection">Explore the collection ${ICON.arrow}</a>
    </div>
    <figure class="fs__art">
      <div class="fs__frame">${pic("flowst8", [360, 561], "The FLOWST8 pattern: bold black organic waves flowing across warm cream.", { sizes: "(min-width:900px) 440px, 86vw", w: 561, h: 1000 })}</div>
      <figcaption><span>FLOWST8</span><span>Signature pattern of BarberRome</span></figcaption>
    </figure>
  </div>
</section>

<section class="sec bio" id="about" aria-labelledby="bio-h">
  <div class="wrap bio__in">
    <div class="bio__head">
      <p class="eyebrow">About</p>
      <h2 id="bio-h">${site.bio.headline.split(" ").map((w) => `<span>${esc(w)}</span>`).join(" ")}</h2>
    </div>
    <div class="bio__body">
      ${site.bio.paragraphs.map((p, i, a) => `<p${i === 0 ? ' class="bio__lead"' : i === a.length - 1 ? ' class="bio__close"' : ""}>${esc(p)}</p>`).join("\n      ")}
      <p class="bio__tag">${esc(site.bio.tagline)}</p>
    </div>
  </div>
${aboutPodcast()}
</section>

${gameTight()}

<section class="dual" aria-label="Barber and rapper">
  <div class="dual__item dual__item--chair">
    ${pic("id-chair", [405, 640], "A barber in an SF cap and pink shirt fades a client's hair with red clippers in a sunlit shop.", { sizes: "(min-width:800px) 21vw, 50vw", w: 405, h: 506 })}
    <div class="dual__txt"><p class="eyebrow">The chair</p><h2>Barber</h2><p>Cutting hair since I was 11. Still in the shop.</p></div>
  </div>
  <div class="dual__item">
    ${pic("card-stage", [400, 640], "A performer in a red cap and red jacket raps into a handheld mic on a dim stage at NorthStar Studio in Vallejo.", { sizes: "(min-width:800px) 21vw, 50vw", w: 400, h: 500 })}
    <div class="dual__txt"><p class="eyebrow">The mic</p><h2>Rapper</h2><p>Bay player music. ${tracks.slice(0, 3).map((t) => esc(t.title)).join(", ")} out now.</p></div>
  </div>
</section>

<section class="sec" id="music" aria-labelledby="music-h">
  <div class="wrap">
    <div class="sec__head">
      <div><p class="eyebrow">Music</p><h2 id="music-h">Tracks</h2></div>
      <p>Tap a track to play it right here. Open the track page for the video and every link.</p>
    </div>
    <ul class="grid">
      ${[lead, ...tracks.filter((t) => t !== lead)].map(tile).join("\n")}
    </ul>
    <p class="more">Also out: ALL I KNOW (feat. ChrisCash, PrimoLeone &amp; 3xCrenshaw), 14 MI$$ON — on <a href="${esc(L.appleMusic)}" target="_blank" rel="noopener" data-track="stream_click" data-platform="apple_music" data-placement="grid_more">Apple Music</a> and <a href="${esc(L.youtubeMusic)}" target="_blank" rel="noopener" data-track="stream_click" data-platform="youtube_music" data-placement="grid_more">YouTube Music</a>.</p>
  </div>
</section>

<section class="join sec" id="join" aria-labelledby="join-h">
  <div class="wrap join__in">
    <div>
      <p class="eyebrow">${FORMS_ON && site.reward.url ? "Unreleased" : "The list"}</p>
      <h2 id="join-h">Join the list</h2>
      <p class="join__lede">${FORMS_ON ? (site.reward.url ? `Drop your email or number and I’ll send you ${esc(site.reward.label)}. New tracks and shows hit this list first.` : "Drop your email or number. New tracks, shows and the unreleased drop (once it’s ready) hit this list first.") : "The list isn’t open yet. New tracks and shows go on Instagram first for now."}</p>
      ${!FORMS_ON ? "" : draft(site.reward.url ? "reward.url set: " + site.reward.url : "reward.url not set — success message says the drop isn't posted yet.")}
    </div>
    ${joinForm("after_grid", { compact: true })}
  </div>
</section>

<section class="sec ctm" id="chair-to-mic" aria-labelledby="ctm-h">
  <div class="wrap sec__head">
    <div><p class="eyebrow">Chair to mic</p><h2 id="ctm-h">How I got here</h2></div>
    <div class="rail-ctl" data-rail-ctl="rail"><button type="button" data-dir="-1" aria-label="Previous card">←</button><button type="button" data-dir="1" aria-label="Next card">→</button></div>
  </div>
  <ol class="rail" id="rail" data-rail tabindex="0" aria-label="Chair to mic, five steps. Scroll sideways.">
    ${CARDS.map((c) => `<li class="card">
      <figure>${pic(c.img, c.widths, c.alt, { sizes: "300px", w: 400, h: 500 })}<figcaption>${esc(c.cap)}</figcaption></figure>
      <div class="card__body"><span class="card__step">${c.step}</span><h3>${esc(c.h)}</h3><p>${esc(c.p)}</p></div>
    </li>`).join("\n    ")}
  </ol>
</section>

<section class="fsc" id="flowst8-collection" aria-labelledby="fsc-h">
  <div class="fsc__band" aria-hidden="true"></div>
  <div class="wrap">
    <div class="fsc__head">
      <div>
        <p class="fsc__kicker"><span>Barber<b>ROME</b></span> <span class="fsc__dot" aria-hidden="true">·</span> <span>Presents</span></p>
        <h2 id="fsc-h">FLOWST8 <span>Collection</span></h2>
      </div>
      <div class="fsc__side">
        <p class="fsc__soon">Coming soon · Future releases</p>
        <p>The FLOWST8 pattern, coming to BarberRome clothing and merchandise: T-shirts, hats, hoodies and jackets.</p>
      </div>
    </div>
    <ul class="fsc__grid" aria-label="FLOWST8 merchandise previews">
      ${[["tee", "T-shirt"], ["hat", "Hat"], ["hoodie", "Hoodie"], ["jacket", "Jacket"]].map(([g, label], i) => `<li class="fsc__item">
        <figure>${pic(`flowst8-${g}`, [400, 800], `Preview mockup: ${label.toLowerCase()} covered in the black-and-cream FLOWST8 pattern.`, { sizes: "(min-width:900px) 270px, 46vw", w: 800, h: 1000 })}<figcaption><span class="fsc__num" aria-hidden="true">0${i + 1}</span><span>${label}</span><span class="fsc__tag">Coming soon</span></figcaption></figure>
      </li>`).join("\n      ")}
    </ul>
    <p class="fsc__foot"><span>Inspire • Represent • Legacy</span><span>Barber. Artist. Entrepreneur. Visionary.</span></p>
  </div>
</section>

<p class="shows-tease wrap"><a href="${B}/shows/">Past shows</a> — So Fresh Kickback III, Big Bites in the Bay #2, and more.</p>

${bgm()}
`;
  return layout({ pathName: "/", title: site.title, description: site.description, body, jsonld: [{ ...artistLd, "@graph": [...artistLd["@graph"], homePageLd] },
    { "@context": "https://schema.org", "@type": "VideoObject", "@id": abs("/#video-game-tight-intro"), name: `${GT.title} — BarberRome`, description: "BarberRome's Game Tight intro video.", thumbnailUrl: abs(GT.poster), contentUrl: abs(GT.src), uploadDate: "2026-11-18", duration: GT.iso },
    { "@context": "https://schema.org", "@type": "VideoObject", "@id": abs("/#video-jungle-life-vlog"), name: "Jungle Life Studio Vlog | Game Tight | Barber Rome | Primo Leone | LT | Chris Cash | DJ IDEA", description: "Jungle Life Studio vlog for BarberRome's Game Tight, with Primo Leone, LT, Chris Cash and DJ IDEA.", thumbnailUrl: abs("/assets/img/poster-jungle-life-vlog-1280.jpg"), embedUrl: `https://www.youtube-nocookie.com/embed/${GT_VLOG.id}`, contentUrl: ytWatch(GT_VLOG.id), uploadDate: GT_VLOG.uploadDate, duration: GT_VLOG.duration },
    { "@context": "https://schema.org", "@type": "VideoObject", "@id": abs("/#video-podcast-icbtb"), name: PODCAST.title, description: `Podcast interview with BarberRome on ${PODCAST.channel}: IV Barber Lounge, fatherhood, Bay Area culture and music.`, thumbnailUrl: abs(`/assets/img/${PODCAST.poster}-1280.jpg`), embedUrl: `https://www.youtube-nocookie.com/embed/${PODCAST.id}`, contentUrl: ytWatch(PODCAST.id), uploadDate: PODCAST.uploadDate, duration: PODCAST.duration, publisher: { "@type": "Organization", name: PODCAST.channel, url: PODCAST.channelUrl }, about: { "@id": abs("/#person") } }], preload });
}

// YouTube upload dates + durations for the track videos, read from each video's YouTube page (Dec 18 2026).
const YT_META = {
  "tSmkDrN3A8s": { uploadDate: "2025-11-05T09:09:55-08:00", duration: "PT2M14S" },
  "DpbIpMfDxnQ": { uploadDate: "2025-11-05T08:57:25-08:00", duration: "PT2M54S" },
  "y18TQdFT898": { uploadDate: "2026-07-02T03:01:22-07:00", duration: "PT2M57S" },
  "ryC7cK5mD_8": { uploadDate: "2026-02-21T13:42:17-08:00", duration: "PT2M21S" },
  "e653fXuzv8Y": { uploadDate: "2026-08-28T03:45:30-07:00", duration: "PT3M8S" }
};

// ---- track pages ----------------------------------------------------------------
function trackPage(t, idx) {
  const prev = tracks[(idx - 1 + tracks.length) % tracks.length];
  const next = tracks[(idx + 1) % tracks.length];
  const title = `${t.title}${t.feat ? ` (feat. ${t.feat})` : ""} — BarberRome | Bay Area Rapper`;
  const description = `Watch and stream ${t.title}${t.feat ? ` feat. ${t.feat}` : ""} by BarberRome, Bay Area rapper from San Francisco living in Vallejo. Released ${fmtDate(t.released)}.`;
  const pw = posterWidths(t);
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { ...recording(t), "@context": undefined, image: abs(`/assets/img/${t.tile.img}-720.jpg`), byArtist: { "@type": "MusicGroup", "@id": abs("/#artist"), name: site.artistName, url: abs("/") } },
      { "@type": "VideoObject", name: t.video.label, thumbnailUrl: abs(`/assets/img/${t.poster.img}-${pw[pw.length - 1]}.jpg`), embedUrl: `https://www.youtube-nocookie.com/embed/${t.video.id}`, contentUrl: ytWatch(t.video.id), description: `${t.video.label} by BarberRome.`, ...(YT_META[t.video.id] || {}) },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "BarberRome", item: abs("/") },
        { "@type": "ListItem", position: 2, name: "Tracks", item: abs("/#music") },
        { "@type": "ListItem", position: 3, name: t.title, item: abs(`/tracks/${t.slug}/`) }
      ] }
    ]
  };
  // VideoObject uploadDate/duration come from YT_META (read from YouTube); videos without an entry omit them rather than guess.
  const body = `
<div class="wrap">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${B}/">BarberRome</a> / <a href="${B}/#music">Tracks</a> / <span aria-current="page">${esc(t.title)}</span></nav>
  <section class="track-hero" aria-labelledby="h1">
    <div class="track-hero__grid">
      <div data-player-root>
        <div class="facade-box">
          <button class="facade" type="button" data-facade data-video="${t.video.id}" data-title="${esc(t.video.label)}" data-track-slug="${t.slug}" aria-label="Play video: ${esc(t.video.label)}">
            ${pic(t.poster.img, pw, t.poster.alt, { sizes: "(min-width:900px) 58vw, 100vw", lazy: false, w: 640, h: 360, priority: true })}
            <span class="facade__btn" aria-hidden="true">${ICON.play}</span>
            <span class="facade__lbl">${esc(t.video.label)}</span>
          </button>
        </div>
        <noscript><p class="small"><a href="${ytWatch(t.video.id)}">Watch on YouTube</a></p></noscript>
      </div>
      <div>
        <p class="eyebrow">BarberRome${t.feat ? ` feat. ${esc(t.feat)}` : ""}</p>
        <h1 class="track-title" id="h1">${esc(t.title)}</h1>
        <ul class="credits">
          <li>Released ${fmtDate(t.released)}</li>
          ${t.credits.map((c) => `<li>${esc(c)}</li>`).join("")}
        </ul>
        <div class="stream-row">${streamLinks(t, "track_page", "btn btn--ghost").join("")}</div>
      </div>
    </div>
  </section>
  ${t.extraVideos.length ? `<section aria-labelledby="more-v" style="margin-top:2rem"><h2 id="more-v" style="font-size:2rem">More from ${esc(t.title)}</h2><div class="extras">${t.extraVideos.map((v) => `<a class="btn btn--ghost" href="${ytWatch(v.id)}" target="_blank" rel="noopener" data-track="stream_click" data-platform="youtube" data-track-slug="${t.slug}" data-placement="track_extra">${esc(v.label)} ${ICON.ext}</a>`).join("")}</div></section>` : ""}
  <section class="sec" aria-labelledby="tj-h" style="padding-bottom:0">
    <div class="join__in" style="display:grid;gap:1rem">
      <div><p class="eyebrow">${FORMS_ON && site.reward.url ? "Unreleased" : "The list"}</p><h2 id="tj-h">Join the list</h2><p class="muted" style="margin-top:.6rem">${FORMS_ON ? (site.reward.url ? `Email or number. I’ll send you ${esc(site.reward.label)}.` : "Email or number. New tracks and shows hit this list first.") : "Not open yet. Follow along on Instagram."}</p></div>
      ${joinForm(`track_${t.slug}`, { compact: true })}
    </div>
  </section>
  <nav class="pn" aria-label="More tracks">
    <a href="${B}/tracks/${prev.slug}/"><small>← Previous</small><b>${esc(prev.title)}</b></a>
    <a class="next" href="${B}/tracks/${next.slug}/"><small>Next →</small><b>${esc(next.title)}</b></a>
  </nav>
  <p style="margin:1.5rem 0 3rem"><a href="${B}/#music">All tracks</a></p>
</div>`;
  return layout({
    pathName: `/tracks/${t.slug}/`, title, description, body, ogType: "music.song", jsonld: [ld], active: "Music",
    ogImage: { url: `/assets/img/${t.tile.img}-720.jpg`, w: 720, h: 720, alt: t.tile.alt }
  });
}


// ---- shows page ----------------------------------------------------------------
function fmtShowDate(iso) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
}
function showPlace(s) {
  const name = s.venue || s.address;
  return {
    "@type": "Place",
    name,
    address: {
      "@type": "PostalAddress",
      streetAddress: s.street,
      addressLocality: s.city,
      addressRegion: s.region,
      addressCountry: "US"
    }
  };
}
function musicEvent(s) {
  const largest = s.widths[s.widths.length - 1];
  const ev = {
    "@type": "MusicEvent",
    name: s.title,
    url: abs(`/shows/#${s.slug}`),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    startDate: s.start,
    endDate: s.end,
    image: abs(`/assets/img/${s.flyer}-${largest}.jpg`),
    location: showPlace(s),
    performer: { "@type": "MusicGroup", "@id": abs("/#artist"), name: site.artistName, url: abs("/") },
    description: `${s.role} at ${s.title}${s.presentedBy ? `, presented by ${s.presentedBy}` : ""}.`
  };
  if (s.presentedBy) ev.organizer = { "@type": "Organization", name: s.presentedBy };
  return ev;
}
function showCard(s) {
  const largest = s.widths[s.widths.length - 1];
  const where = [s.venue, s.address].filter(Boolean).join(", ");
  const extras = [s.allAges ? "All ages" : null].filter(Boolean);
  return `<li class="show" id="${esc(s.slug)}">
      <button type="button" class="show__flyer" data-lightbox data-full="${B}/assets/img/${s.flyer}-${largest}.jpg" data-alt="${esc(s.alt)}" aria-label="View larger flyer for ${esc(s.title)}">
        ${pic(s.flyer, s.widths, s.alt, { sizes: "(min-width:800px) 320px, 70vw", w: s.widths[0], h: Math.round(s.widths[0] * 1.7), lazy: true })}
      </button>
      <div class="show__body">
        <p class="eyebrow">${esc(s.role)}</p>
        <h2>${esc(s.title)}</h2>
        ${s.presentedBy ? `<p class="show__by">Presented by ${esc(s.presentedBy)}</p>` : ""}
        <p class="show__when"><time datetime="${esc(s.start)}">${esc(fmtShowDate(s.start))}</time> · ${esc(s.hours)}</p>
        <p class="show__where">${esc(where)}</p>
        ${extras.length ? `<p class="show__meta">${extras.map(esc).join(" · ")}</p>` : ""}
      </div>
    </li>`;
}
function showsPage() {
  const title = "Past Shows & Performances | BarberRome | Bay Area Rapper";
  const description = "Past shows and performances by BarberRome, Bay Area rapper and barber from San Francisco living in Vallejo: So Fresh Kickback III and Big Bites in the Bay #2 in Vallejo, CA.";
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: "Past shows",
        url: abs("/shows/"),
        description,
        isPartOf: { "@id": abs("/#website") },
        mainEntity: {
          "@type": "ItemList",
          itemListOrder: "https://schema.org/ItemListOrderDescending",
          numberOfItems: shows.length,
          itemListElement: shows.map((s, i) => ({ "@type": "ListItem", position: i + 1, url: abs(`/shows/#${s.slug}`), item: musicEvent(s) }))
        }
      },
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "BarberRome", item: abs("/") },
        { "@type": "ListItem", position: 2, name: "Shows", item: abs("/shows/") }
      ] }
    ]
  };
  const body = `
<div class="wrap shows-page">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="${B}/">BarberRome</a> / <span aria-current="page">Shows</span></nav>
  <p class="eyebrow">Live</p>
  <h1 id="h1">Past shows</h1>
  <p class="shows-page__lede muted">Performances, newest first.</p>
  <ol class="shows__list">
    ${shows.map(showCard).join("\n    ")}
  </ol>
</div>`;
  return layout({ pathName: "/shows/", title, description, body, jsonld: [ld], active: "Shows" });
}

// ---- simple pages -------------------------------------------------------------
function simple(pathName, title, h1, html, { noindex = false } = {}) {
  return layout({ pathName, title: `${title} | BarberRome`, description: descriptions[pathName] || site.description, noindex, body: `<div class="wrap page"><h1>${h1}</h1>${html}</div>` });
}
// Page-specific meta descriptions (the home description stays the default elsewhere).
const descriptions = {
  "/privacy/": "How BarberRome handles email and phone signups, texts, booking inquiries and YouTube videos on barberrome.com."
};
const joinThanks = simple("/join/thanks/", "You're on the list", "You’re on the list", `
<p>Thanks for joining.</p>
${site.reward.url ? `<p class="reward">Here’s ${esc(site.reward.label)}: <a href="${esc(site.reward.url)}" data-track="reward_open">open it</a>.</p>` : `<p class="reward">The unreleased drop isn’t posted yet. It goes to this list first.</p>`}
<p><a class="btn" href="${B}/#music">Back to the music</a></p>`, { noindex: true });
const bookingThanks = simple("/booking/thanks/", "Inquiry sent", "Inquiry sent", `<p>Got it. I’ll get back to you.</p><p><a class="btn" href="${B}/">Back home</a></p>`, { noindex: true });
const privacy = simple("/privacy/", "Privacy", "Privacy", `
${FORMS_ON ? "" : "<p><strong>Right now this site doesn’t collect anything:</strong> signups and booking requests aren’t open here yet. The notes below apply once they are.</p>"}
<p>If you join the list, I keep your email and/or phone number to send you BarberRome music, show news and the unreleased drop. That’s it. I don’t sell it.</p>
<h2>Texts</h2><p>If you add a number and check the box, you agree to get texts from BarberRome. Message frequency varies. Msg &amp; data rates may apply. Reply STOP to stop, HELP for help.</p>
<h2>Booking</h2><p>Booking inquiries are only used to answer you.</p>
${FS ? "<h2>Form service</h2><p>Signup and booking forms are delivered by email through FormSubmit (formsubmit.co), a third-party service that handles the submission and may show a spam check. Their privacy policy applies to that step.</p>" : ""}
<h2>Removal</h2><p>To get removed, reply STOP to a text, use the unsubscribe link in any email, or DM <a href="${esc(L.instagram)}">${esc(L.instagramHandle)}</a>.</p>
<h2>Videos</h2><p>Videos play through YouTube’s privacy-enhanced embed and only load after you tap play.</p>`);
const notFound = layout({ pathName: "/404.html", title: "Not found | BarberRome", description: site.description, noindex: true,
  body: `<div class="wrap page"><h1>Wrong turn</h1><p>That page isn’t here.</p><p><a class="btn" href="${B}/#music">Go to the music</a></p></div>` });

// ---- write -------------------------------------------------------------------
fs.rmSync(OUT, { recursive: true, force: true });
// cache-bust images: every /assets/img/<file> reference in HTML gets ?v=<content hash>, so replaced photos
// with the same file name are re-fetched instead of served from a stale browser/CDN cache.
const IMG_V = new Map();
const imgV = (html) => html.replace(/\/assets\/(img|audio|video)\/([A-Za-z0-9._-]+\.(?:jpg|webp|png|m4a|mp4))(?![?\w.])/g, (m, dir, f) => {
  const k = `${dir}/${f}`;
  if (!IMG_V.has(k)) IMG_V.set(k, hashFile(`assets/${k}`));
  return `/assets/${k}?v=${IMG_V.get(k)}`;
});
const write = (rel, content) => { const p = path.join(OUT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, rel.endsWith(".html") ? imgV(content) : content); };
fs.cpSync(path.join(SRC, "assets"), path.join(OUT, "assets"), { recursive: true });
write("index.html", home());
tracks.forEach((t, i) => write(`tracks/${t.slug}/index.html`, trackPage(t, i)));
if (FORMS_ON) {
  write("join/thanks/index.html", joinThanks);
  write("booking/thanks/index.html", bookingThanks);
}
write("privacy/index.html", privacy);
write("shows/index.html", showsPage());
write("404.html", notFound);
const today = new Date().toISOString().slice(0, 10);
const urls = ["/", ...tracks.map((t) => `/tracks/${t.slug}/`), "/shows/", "/privacy/"];
// video sitemap: the videos embedded on the home page (thumbnails are the local posters shown before play)
const homeVideos = [
  { thumb: GT.poster, title: `${GT.title} — BarberRome`, description: "BarberRome's Game Tight intro video.", content: abs(GT.src), date: "2026-11-18", duration: 59 },
  { thumb: "/assets/img/poster-jungle-life-vlog-1280.jpg", title: "Jungle Life Studio Vlog | Game Tight | Barber Rome | Primo Leone | LT | Chris Cash | DJ IDEA", description: "Jungle Life Studio vlog for BarberRome's Game Tight, with Primo Leone, LT, Chris Cash and DJ IDEA.", player: `https://www.youtube-nocookie.com/embed/${GT_VLOG.id}`, date: GT_VLOG.uploadDate, duration: 215 },
  { thumb: `/assets/img/${PODCAST.poster}-1280.jpg`, title: PODCAST.title, description: `Podcast interview with BarberRome on ${PODCAST.channel}: IV Barber Lounge, fatherhood, Bay Area culture and music.`, player: `https://www.youtube-nocookie.com/embed/${PODCAST.id}`, date: PODCAST.uploadDate, duration: 4582 }
];
const videoXml = (v) => `    <video:video>
      <video:thumbnail_loc>${abs(v.thumb)}</video:thumbnail_loc>
      <video:title>${esc(v.title)}</video:title>
      <video:description>${esc(v.description)}</video:description>
${v.content ? `      <video:content_loc>${v.content}</video:content_loc>\n` : ""}${v.player ? `      <video:player_loc>${v.player}</video:player_loc>\n` : ""}      <video:duration>${v.duration}</video:duration>
      <video:publication_date>${v.date}</video:publication_date>
      <video:family_friendly>yes</video:family_friendly>
    </video:video>`;
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${urls.map((u) => `  <url>\n    <loc>${abs(u)}</loc>\n    <lastmod>${today}</lastmod>${u === "/" ? "\n" + homeVideos.map(videoXml).join("\n") : ""}\n  </url>`).join("\n")}
</urlset>
`);
write("robots.txt", `User-agent: *
Allow: /
${FORMS_ON ? `Disallow: ${B}/join/thanks/\nDisallow: ${B}/booking/thanks/\n` : ""}
Sitemap: ${abs("/sitemap.xml")}
`);
console.log(`Built ${urls.length + (FORMS_ON ? 3 : 1)} pages → ${path.relative(ROOT, OUT)}/  (SITE_URL=${SITE_URL}, base="${B}", forms=${FORMS}${DRAFT ? ", DRAFT" : ""})`);
