"use strict";
const TOPICS = { all: "For you", github: "GitHub trends", mac: "Mac news", dev: "Developer", ai: "AI", film: "AI film", mini: "Mac tips", saved: "Saved" };
const $ = (s) => document.querySelector(s);
const feed = $("#feed");
const read = (k, d) => { try { return JSON.parse(localStorage.getItem("lf-" + k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem("lf-" + k, JSON.stringify(v)); } catch { /* private mode */ } };

let posts = [], sources = [], updated = null;
let saved = read("saved", []), hidden = new Set(read("hidden", []));
const seen = new Set(read("seen", [])), seenAtStart = new Set(seen);
let topic = "all";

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

/* New posts first, topics taking turns so no single one takes over. */
function arrange(list) {
  const day = Math.floor(Date.now() / 864e5);
  const shuffle = (id) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, day * 7919);
  const rank = (a, b) => (a.step || b.step ? (a.step || 99) - (b.step || 99) : a.date && b.date ? new Date(b.date) - new Date(a.date) : shuffle(a.id) - shuffle(b.id));
  const turns = (items) => {
    const by = {};
    for (const p of items) (by[p.topic + (p.date ? "" : "-tip")] ??= []).push(p);
    const rows = Object.values(by).map((r) => r.sort(rank)), out = [];
    for (let i = 0; rows.some((r) => i < r.length); i++) for (const r of rows) if (r[i]) out.push(r[i]);
    return out;
  };
  return [...turns(list.filter((p) => !seenAtStart.has(p.id))), ...turns(list.filter((p) => seenAtStart.has(p.id)))];
}

function visual(p) {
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
  const label = p.stars ? "View project" : p.date ? "Read article" : "Read guide";
  const post = el("article", { className: "post" + (v ? "" : " plain") },
    v,
    el("div", { className: "body" },
      el("p", { className: "source" }, by),
      el("h2", { className: p.title.length > 48 ? "long" : "" }, p.title),
      p.summary && el("p", { className: "summary" + (p.detail ? " lead" : "") }, p.summary),
      p.detail && el("p", { className: "summary" }, p.detail),
      el("div", { className: "actions" },
        safe(p.url) && el("a", { className: "solid", href: p.url, target: "_blank", rel: "noopener noreferrer" }, el("span", {}, label)),
        save, share)));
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
  for (const e of entries) if (e.isIntersecting) {
    clearTimeout(timer);
    const id = e.target.dataset.id;
    if (id) timer = setTimeout(() => { seen.add(id); write("seen", [...seen].slice(-1500)); }, 1200);
  }
}, { root: feed, threshold: 0.7 });

function render() {
  const list = topic === "saved" ? saved : arrange(posts.filter((p) => !hidden.has(p.source) && (topic === "all" || p.topic === topic)));
  watcher.disconnect();
  feed.classList.remove("smooth");
  const cards = list.map(card);
  if (list.length) cards.push(message("That's everything for now", "New posts are collected every few hours.", "Back to the top", () => step(-Infinity)));
  else if (topic === "saved") cards.push(message("Nothing saved yet", "Choose Save on any post to keep it here on this device.", "See all posts", () => pick("all")));
  else cards.push(message("No posts here yet", "This topic's sources are switched off, or haven't been collected yet.", "Check sources", openSources));
  feed.replaceChildren(...cards);
  feed.scrollTop = 0;
  feed.classList.add("smooth");
  cards.forEach((c) => watcher.observe(c));
}

function pick(t) {
  topic = t;
  for (const b of $("#tabs").children) {
    const on = b.dataset.t === t;
    b.setAttribute("aria-pressed", on);
    if (on) $("#tabs").scrollLeft = b.offsetLeft - $("#tabs").offsetLeft - 60;
  }
  render();
}
function step(n) {
  const h = feed.clientHeight;
  feed.scrollTo({ top: n === -Infinity ? 0 : (Math.round(feed.scrollTop / h) + n) * h });
}

function openSources() {
  $("#updated").textContent = updated ? "Last collected " + ago(updated) + ". Untick a source to hide it on this device." : "Posts haven't been collected yet.";
  const names = [...sources.filter((s) => s.name !== "GitHub AI film"), ...[...new Set(posts.filter((p) => !p.date).map((p) => p.source))].filter((n) => !sources.some((s) => s.name === n)).map((name) => ({ name, ok: true }))];
  $("#source-list").replaceChildren(...names.map((s) => {
    const n = posts.filter((p) => p.source === s.name).length;
    const box = el("input", { type: "checkbox", checked: !hidden.has(s.name) });
    box.onchange = () => { box.checked ? hidden.delete(s.name) : hidden.add(s.name); write("hidden", [...hidden]); };
    return el("li", {}, el("label", {}, box, el("span", {}, s.name), el("small", {}, s.ok ? `${n} ${n === 1 ? "post" : "posts"}` : "Couldn't be reached")));
  }));
  $("#sources").showModal();
}

$("#open-sources").onclick = openSources;
$("#sources").addEventListener("close", render);
for (const [t, name] of Object.entries(TOPICS)) {
  const b = el("button", { type: "button" }, name);
  b.dataset.t = t; b.onclick = () => pick(t); $("#tabs").append(b);
}
addEventListener("keydown", (e) => {
  if ($("#sources").open || e.metaKey || e.ctrlKey || e.altKey) return;
  const n = { ArrowDown: 1, j: 1, PageDown: 1, ArrowUp: -1, k: -1, PageUp: -1 }[e.key];
  if (n) { e.preventDefault(); step(n); }
});

const load = (f) => fetch("data/" + f, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
Promise.allSettled([load("feed.json"), load("tips.json")]).then(([f, t]) => {
  if (f.value) ({ sources, updated } = f.value);
  posts = [...(f.value?.items || []), ...(t.value || [])];
  if (!posts.length) return feed.replaceChildren(message("Posts couldn't be loaded", "Check your connection, then try again.", "Try again", () => location.reload()));
  pick("all");
});
