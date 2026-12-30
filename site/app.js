"use strict";
const TOPICS = { all: "For you", videos: "Videos", github: "GitHub trends", mac: "Mac news", dev: "Developer", ai: "AI", film: "AI film", xr: "WebXR and Quest", unity: "Unity", blender: "Blender", mini: "Mac tips", saved: "Saved" };
const $ = (s) => document.querySelector(s);
const feed = $("#feed");
const read = (k, d) => { try { return JSON.parse(localStorage.getItem("lf-" + k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem("lf-" + k, JSON.stringify(v)); } catch { /* private mode */ } };

let posts = [], sources = [], updated = null;
let saved = read("saved", []), hidden = new Set(read("hidden", []));
const seen = new Set(read("seen", [])), seenAtStart = new Set(seen);
let topic = "all";
let votes = read("votes", {}); // post id -> { v: 1 or -1, t: topic, s: source, w: words from the title }

/* Text always goes in as text, never as HTML, because it comes from other sites. */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.filter((x) => x != null && x !== ""));
  return n;
}
const safe = (u) => (/^https?:\/\//.test(u || "") ? u : null);
const compact = (n) => new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function ago(date) {
  const h = (Date.now() - new Date(date)) / 36e5;
  const f = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
  return h < 1 ? "just now" : h < 24 ? f.format(-Math.floor(h), "hour") : f.format(-Math.floor(h / 24), "day");
}

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 1800);
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("Your browser blocked copying"); }
}

/* What More and Less have taught the feed. It never leaves this browser. */
const DULL = new Set("about after again build building could first from have here into just like made make more most need open over should source some than that their them these they this using video what when where which while will with without without your you're".split(" "));
const keywords = (s) => [...new Set((s.toLowerCase().match(/[a-z][a-z0-9.+-]{3,}/g) || []).filter((w) => !DULL.has(w)))];
const clamp = (n, m) => Math.max(-m, Math.min(m, n));
function taste() {
  const t = {}, s = {}, w = {};
  for (const x of Object.values(votes)) {
    t[x.t] = (t[x.t] || 0) + x.v; s[x.s] = (s[x.s] || 0) + x.v;
    for (const k of x.w) w[k] = (w[k] || 0) + x.v;
  }
  return {
    topic: (k) => 2 ** clamp((t[k] || 0) / 2, 2.5),
    post: (p) => clamp((s[p.source] || 0) + 0.7 * keywords(p.title).reduce((n, k) => n + (w[k] || 0), 0), 6),
  };
}

/* New posts first. Topics take turns, and ones you want more of get more turns. */
function arrange(list) {
  const mine = taste();
  const like = (p) => +new Date(p.date) + mine.post(p) * 864e5; // each point is worth a day
  const day = Math.floor(Date.now() / 864e5);
  const shuffle = (id) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, day * 7919);
  const rank = (a, b) => (a.step || b.step ? (a.step || 99) - (b.step || 99) : a.date && b.date ? like(b) - like(a) : shuffle(a.id) - shuffle(b.id));
  const turns = (items) => {
    const by = {};
    for (const p of items) (by[p.topic + (p.video ? "-video" : p.date ? "" : "-tip")] ??= []).push(p);
    const rows = Object.values(by).map((r) => ({ posts: r.sort(rank), weight: mine.topic(r[0].topic) * (r[0].date ? 1 : 0.6), turn: 0 }));
    const out = [];
    while (out.length < items.length) {
      const live = rows.filter((r) => r.posts.length), total = live.reduce((n, r) => n + r.weight, 0);
      for (const r of live) r.turn += r.weight;
      const next = live.reduce((a, b) => (b.turn > a.turn ? b : a));
      next.turn -= total;
      out.push(next.posts.shift());
    }
    return out;
  };
  return [...turns(list.filter((p) => !seenAtStart.has(p.id))), ...turns(list.filter((p) => seenAtStart.has(p.id)))];
}

/* Nothing loads from YouTube's player until you press play. */
function player(p) {
  const box = el("div", { className: "visual video" });
  const idle = () => {
    const b = el("button", { className: "play", type: "button" }, el("img", { alt: "", loading: "lazy", referrerPolicy: "no-referrer", src: p.image }), el("span", {}, "Play video"));
    b.setAttribute("aria-label", "Play video: " + p.title);
    b.onclick = () => {
      box.replaceChildren(el("iframe", { title: p.title, allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", referrerPolicy: "strict-origin-when-cross-origin", src: `https://www.youtube-nocookie.com/embed/${p.video}?autoplay=1&playsinline=1&rel=0` }));
    };
    box.replaceChildren(b);
  };
  box.stop = () => { if (box.querySelector("iframe")) idle(); };
  idle();
  return box;
}

function visual(p) {
  if (/^[\w-]{11}$/.test(p.video || "")) return player(p);
  if (p.keys) return el("div", { className: "visual" }, el("div", { className: "keys" }, ...p.keys.map((k) => el("kbd", {}, k))));
  if (p.prompt) {
    const b = el("button", { className: "command prompt", type: "button" }, el("q", {}, p.prompt), el("span", {}, "Copy prompt"));
    b.onclick = () => copy(p.prompt, "Prompt copied");
    return el("div", { className: "visual" }, b);
  }
  if (p.command) {
    const b = el("button", { className: "command", type: "button" }, el("code", {}, p.command), el("span", {}, "Copy command"));
    b.onclick = () => copy(p.command, "Command copied");
    return el("div", { className: "visual" }, b);
  }
  if (p.stars) return el("div", { className: "visual" }, el("div", { className: "stars" }, el("b", {}, compact(p.stars)), el("span", {}, "GitHub stars since " + new Date(p.date).toLocaleDateString("en-GB", { day: "numeric", month: "long" }))));
  if (safe(p.image)) {
    const box = el("div", { className: "visual" });
    const img = el("img", { alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer" });
    img.onerror = () => { box.closest(".post")?.classList.add("plain"); box.remove(); };
    img.src = p.image;
    box.append(img);
    return box;
  }
  return null;
}

function card(p) {
  const v = visual(p);
  const by = p.stars ? `${p.owner} on GitHub${p.language ? ", written in " + p.language : ""}` : p.date ? `${p.source}, ${ago(p.date)}` : p.step ? `Make an AI film, step ${p.step} of ${p.steps}` : `Tip from ${p.source}`;
  const save = el("button", { type: "button" });
  const paint = () => { const on = saved.some((s) => s.id === p.id); save.textContent = on ? "Saved" : "Save"; save.setAttribute("aria-pressed", on); };
  save.onclick = () => {
    saved = saved.some((s) => s.id === p.id) ? saved.filter((s) => s.id !== p.id) : [p, ...saved].slice(0, 300);
    write("saved", saved); paint();
  };
  paint();
  const share = el("button", { type: "button" }, "Share");
  share.onclick = () => navigator.share ? navigator.share({ title: p.title, url: p.url }).catch(() => {}) : copy(p.url, "Link copied");
  const vote = (v, name) => {
    const b = el("button", { type: "button" }, name);
    b.dataset.v = v; b.setAttribute("aria-pressed", votes[p.id]?.v === v);
    b.onclick = () => {
      const off = votes[p.id]?.v === v;
      if (off) delete votes[p.id]; else votes[p.id] = { v, t: p.topic, s: p.source, w: keywords(p.title).slice(0, 12) };
      const ids = Object.keys(votes); if (ids.length > 500) delete votes[ids[0]];
      write("votes", votes);
      for (const x of b.parentNode.children) x.setAttribute("aria-pressed", votes[p.id]?.v === +x.dataset.v);
      toast(off ? "Choice cleared" : v > 0 ? "You'll see more like this" : "You'll see less like this");
      reflow();
      if (!off && v < 0) step(1);
    };
    return b;
  };
  const label = p.video ? "YouTube" : p.stars ? "View project" : p.date ? "Read article" : "Read guide";
  const post = el("article", { className: "post" + (v ? "" : " plain") + (p.video ? (p.short ? " tall" : " wide") : "") },
    v,
    el("div", { className: "body" },
      el("p", { className: "source" }, by),
      el("h2", { className: p.title.length > 48 ? "long" : "" }, p.title),
      p.plain ? el("p", { className: "summary lead" }, p.plain.what) : p.summary && el("p", { className: "summary" + (p.detail ? " lead" : "") }, p.summary),
      p.plain ? p.plain.why && el("p", { className: "summary" }, p.plain.why) : p.detail && el("p", { className: "summary" }, p.detail),
      p.plain && el("p", { className: "ai" }, "Summary written by AI, so check the original"),
      el("div", { className: "actions" },
        safe(p.url) && el("a", { className: "solid", href: p.url, target: "_blank", rel: "noopener noreferrer" }, el("span", {}, label)),
        save, share),
      el("div", { className: "votes" }, vote(1, "More like this"), vote(-1, "Less like this"))));
  post.dataset.topic = p.topic; post.dataset.id = p.id;
  return post;
}

function message(title, text, action, run) {
  const b = el("button", { type: "button", className: "solid" }, action);
  b.onclick = run;
  const post = el("article", { className: "post plain" }, el("div", { className: "body" }, el("h2", {}, title), el("p", { className: "summary" }, text), el("div", { className: "actions" }, b)));
  post.dataset.topic = "end";
  return post;
}

let timer;
const watcher = new IntersectionObserver((entries) => {
  for (const e of entries) if (!e.isIntersecting) e.target.querySelector(".video")?.stop(); else {
    clearTimeout(timer);
    const id = e.target.dataset.id;
    if (id) timer = setTimeout(() => { seen.add(id); write("seen", [...seen].slice(-1500)); }, 1200);
  }
}, { root: feed, threshold: 0.7 });

const choose = () => topic === "saved" ? saved : arrange(posts.filter((p) => !hidden.has(p.source) &&
  (topic === "all" ? votes[p.id]?.v !== -1 : topic === "videos" ? p.video : p.topic === topic)));

/* After a vote, reorder what's still to come without moving what you've already passed. */
function reflow() {
  if (topic !== "all") return;
  const cards = [...feed.children], keep = cards.slice(0, Math.round(feed.scrollTop / feed.clientHeight) + 1);
  const kept = new Set(keep.map((c) => c.dataset.id)), byId = new Map(cards.map((c) => [c.dataset.id, c])), end = cards.at(-1);
  const next = choose().filter((p) => !kept.has(p.id)).map((p) => byId.get(p.id) || card(p));
  for (const c of cards.slice(keep.length)) if (c !== end) { watcher.unobserve(c); c.remove(); }
  for (const c of next) { feed.insertBefore(c, keep.includes(end) ? null : end); watcher.observe(c); }
}

const places = {}; // tab -> the post you were on, so changing tabs doesn't lose it
const current = () => feed.children[Math.round(feed.scrollTop / (feed.clientHeight || 1))]?.dataset.id;

function render() {
  const list = choose();
  watcher.disconnect();
  feed.classList.remove("smooth");
  const cards = list.map(card);
  if (list.length) cards.push(message("That's everything for now", "New posts are collected every few hours.", "Back to the top", () => step(-Infinity)));
  else if (topic === "saved") cards.push(message("Nothing saved yet", "Choose Save on any post to keep it here on this device.", "See all posts", () => pick("all")));
  else cards.push(message("No posts here yet", "This topic's sources are switched off, or haven't been collected yet.", "Check sources", openSources));
  feed.replaceChildren(...cards);
  const back = cards.findIndex((c) => c.dataset.id && c.dataset.id === places[topic]);
  feed.scrollTop = Math.max(0, back) * feed.clientHeight;
  feed.classList.add("smooth");
  cards.forEach((c) => watcher.observe(c));
}

function pick(t, way = 0) {
  if (t === topic) delete places[t]; // choosing the tab you're on goes back to its top
  else places[topic] = current();
  topic = t;
  for (const b of $("#tabs").children) {
    const on = b.dataset.t === t;
    b.setAttribute("aria-pressed", on);
    if (on) $("#tabs").scrollLeft = b.offsetLeft - $("#tabs").offsetLeft - 60;
  }
  render();
  if (way && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    feed.animate([{ transform: `translateX(${way * 100}%)` }, { transform: "none" }], { duration: 220, easing: "ease-out" });
}
function turn(way) {
  const all = Object.keys(TOPICS), next = all[all.indexOf(topic) + way];
  if (next) pick(next, way);
}
function step(n) {
  const h = feed.clientHeight;
  feed.scrollTo({ top: n === -Infinity ? 0 : (Math.round(feed.scrollTop / h) + n) * h });
}

function openSources() {
  $("#updated").textContent = updated ? "Last collected " + ago(updated) + ". Untick a source to hide it on this device." : "Posts haven't been collected yet.";
  const names = [...sources, ...[...new Set(posts.filter((p) => !p.date).map((p) => p.source))].filter((n) => !sources.some((s) => s.name === n)).map((name) => ({ name, ok: true }))];
  $("#source-list").replaceChildren(...names.map((s) => {
    const n = posts.filter((p) => p.source === s.name).length;
    const box = el("input", { type: "checkbox", checked: !hidden.has(s.name) });
    box.onchange = () => { box.checked ? hidden.delete(s.name) : hidden.add(s.name); write("hidden", [...hidden]); };
    return el("li", {}, el("label", {}, box, el("span", {}, s.name), el("small", {}, s.ok ? `${n} ${n === 1 ? "post" : "posts"}` : "Couldn't be reached")));
  }));
  $("#sources").showModal();
}

$("#forget").onclick = () => { votes = {}; write("votes", votes); toast("For you has been reset"); };
$("#open-sources").onclick = openSources;
$("#sources").addEventListener("close", () => { places[topic] = current(); render(); });
for (const [t, name] of Object.entries(TOPICS)) {
  const b = el("button", { type: "button" }, name);
  b.dataset.t = t; b.onclick = () => pick(t); $("#tabs").append(b);
}
addEventListener("keydown", (e) => {
  if ($("#sources").open || e.metaKey || e.ctrlKey || e.altKey) return;
  const n = { ArrowDown: 1, j: 1, PageDown: 1, ArrowUp: -1, k: -1, PageUp: -1 }[e.key];
  if (n) { e.preventDefault(); step(n); }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); turn(e.key === "ArrowRight" ? 1 : -1); }
});

/* Swipe left or right to change tab. Swipes from the very edge are left for the browser's own back gesture. */
let from = null;
feed.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  from = e.touches.length === 1 && t.clientX > 24 && t.clientX < innerWidth - 24 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
}, { passive: true });
feed.addEventListener("touchcancel", () => { from = null; });
feed.addEventListener("touchend", (e) => {
  if (!from) return;
  const t = e.changedTouches[0], x = t.clientX - from.x, y = t.clientY - from.y, quick = Date.now() - from.at < 700;
  from = null;
  if (quick && Math.abs(x) > 55 && Math.abs(x) > Math.abs(y) * 1.8) turn(x < 0 ? 1 : -1);
});
/* The same with two fingers on a trackpad. One gesture sends many events, so wait for it to finish. */
let pushed = 0, moved = false, rest;
feed.addEventListener("wheel", (e) => {
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
  e.preventDefault();
  clearTimeout(rest); rest = setTimeout(() => { pushed = 0; moved = false; }, 160);
  pushed += e.deltaX;
  if (!moved && Math.abs(pushed) > 60) { moved = true; turn(pushed > 0 ? 1 : -1); }
}, { passive: false });

const load = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
Promise.allSettled([load("feed.json"), load("tips.json")]).then(([f, t]) => {
  if (f.value) ({ sources, updated } = f.value);
  posts = [...(f.value?.items || []), ...(t.value || [])];
  if (!posts.length) return feed.replaceChildren(message("Posts couldn't be loaded", "Check your connection, then try again.", "Try again", () => location.reload()));
  pick("all");
});
