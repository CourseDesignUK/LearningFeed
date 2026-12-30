"""Builds site/data/feed.json from free, keyless sources. Standard library only.

One broken source never breaks the feed: its earlier posts are kept and the
problem is recorded in the "sources" list, which the site shows.
"""
import concurrent.futures as cf, datetime as dt, email.utils, gzip, hashlib, html, json
import os, pathlib, re, sys, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "site/data/feed.json"
CFG = json.loads((ROOT / "scripts/sources.json").read_text())
NOW = dt.datetime.now(dt.timezone.utc)
BLOCK = re.compile(CFG["block_title"], re.I)
REPO_BLOCK = re.compile(r"crack|cheat|aimbot|keygen|free[- ]?download|airdrop|casino|nsfw|activator|sniper|uncensored|sponsored|spicy|undress|(face|character)[- ]?swap", re.I)
MEDIA = "{http://search.yahoo.com/mrss/}"


def get(url, accept="*/*", limit=6_000_000):
    headers = {"User-Agent": "LearningFeed/1.0 (personal reader)", "Accept": accept}
    token = os.environ.get("GITHUB_TOKEN")
    if token and urllib.parse.urlsplit(url).hostname == "api.github.com":
        headers["Authorization"] = "Bearer " + token
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=20) as r:
        body = r.read(limit)
    # Some sites send gzip even when it wasn't asked for.
    return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body


def web_url(u, base=None):
    """Only ever let http(s) links through to the page."""
    u = (u or "").strip()
    u = urllib.parse.urljoin(base, u) if base else u
    return u if re.match(r"https?://[^\s]+$", u) else None


class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.out, self.skip, self.img = [], 0, None

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "figcaption"):
            self.skip += 1
        if tag == "img" and not self.img:
            a = dict(attrs)
            if a.get("width") not in ("1", "0"):
                self.img = a.get("src")
        if tag in ("p", "br", "li", "div", "h1", "h2", "h3"):
            self.out.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "figcaption") and self.skip:
            self.skip -= 1

    def handle_data(self, d):
        if not self.skip:
            self.out.append(d)


def parse_html(s):
    p = Text()
    p.feed(s or "")
    p.close()
    return re.sub(r"\s+", " ", "".join(p.out)).strip(), p.img


def shorten(s, n=300):
    s = re.sub(r"\s*(The post .{0,200} appeared first on .*|Continue reading.*|Read more.*|\[…\]|\[\.\.\.\])$", "", s).strip()
    if len(s) <= n:
        return s
    cut = s[:n]
    end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
    return cut[: end + 1] if end > n * 0.45 else cut.rsplit(" ", 1)[0].rstrip(",;:") + "…"


def when(s):
    if not s:
        return None
    try:
        d = email.utils.parsedate_to_datetime(s)
    except (ValueError, TypeError):
        try:
            d = dt.datetime.fromisoformat(s.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def item(topic, source, title, summary, url, date, image=None, **extra):
    return {"id": hashlib.sha1(url.encode()).hexdigest()[:12], "topic": topic, "source": source,
            "title": title, "summary": summary, "url": url,
            "date": date.astimezone(dt.timezone.utc).isoformat(timespec="seconds"), "image": image, **extra}


def parse_feed(raw, src):
    root, items = ET.fromstring(raw), []
    local = lambda e: e.tag.rsplit("}", 1)[-1]
    for e in (x for x in root.iter() if local(x) in ("item", "entry")):
        f, link, image = {}, None, None
        for c in e:
            n = local(c)
            if n == "link":
                if c.get("href") and c.get("rel", "alternate") == "alternate":
                    link = c.get("href")
                elif c.text and c.text.strip():
                    link = c.text
            elif n == "enclosure" and c.get("type", "").startswith("image"):
                image = image or c.get("url")
            elif not c.tag.startswith(MEDIA):
                f.setdefault(n, "".join(c.itertext()))
        for m in e.iter():
            if m.tag in (MEDIA + "content", MEDIA + "thumbnail") and m.get("url"):
                if m.get("medium", "image") == "image" and not m.get("type", "image").startswith("video"):
                    image = image or m.get("url")
        url, date = web_url(link), when(f.get("pubDate") or f.get("published") or f.get("updated") or f.get("date"))
        title = parse_html(html.unescape(f.get("title", "")))[0]
        body = f.get("description") or f.get("summary") or f.get("encoded") or f.get("content") or ""
        text, img = parse_html(body)
        if not img and f.get("encoded"):
            img = parse_html(f["encoded"])[1]
        if not (url and date and title):
            continue
        hay = title + " " + text[:400]
        if (NOW - date).days > src.get("max_age_days", CFG["max_age_days"]) or BLOCK.search(title):
            continue
        if src.get("require") and not re.search(src["require"], hay, re.I):
            continue
        if src.get("block") and re.search(src["block"], title, re.I):
            continue
        topic = "mini" if re.search(r"mac mini", title, re.I) else src["topic"]
        items.append(item(topic, src["name"], title, shorten(text), url, date, web_url(image or img, url)))
        if len(items) >= CFG["per_source"]:
            break
    return items


def enrich(it):
    """Fill a missing picture or summary from the article's own preview tags."""
    if it["image"] and len(it["summary"]) > 60:
        return
    try:
        page = get(it["url"], "text/html", 400_000).decode("utf-8", "replace")
    except Exception:
        return
    meta = {}
    for tag in re.findall(r"<meta\b[^>]*>", page, re.I):
        k = re.search(r"""(?:property|name)=["']([^"']+)""", tag, re.I)
        v = re.search(r"""content=(["'])(.*?)\1""", tag, re.I | re.S)
        if k and v:
            meta.setdefault(k[1].lower(), html.unescape(v[2]))
    it["image"] = it["image"] or web_url(meta.get("og:image"), it["url"])
    if len(it["summary"]) <= 60:
        it["summary"] = shorten(meta.get("og:description") or meta.get("description") or it["summary"])


def rss(src):
    items = parse_feed(get(src["url"]), src)
    for it in items:
        enrich(it)
    return items


def readme_intro(full_name):
    try:
        md = get(f"https://api.github.com/repos/{full_name}/readme", "application/vnd.github.raw+json", 200_000).decode("utf-8", "replace")
    except Exception:
        return ""
    md = re.sub(r"```.*?```|<!--.*?-->", "", md, flags=re.S)
    for para in re.split(r"\n\s*\n", md):
        if re.match(r"\s*([#|>*+-]|\d+\.|!\[|\[!)", para):
            continue
        t = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", para)
        t = parse_html(re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t))[0]
        t = re.sub(r"[*_`]{1,3}", "", t).strip()
        if len(t) > 80 and sum(c.isascii() for c in t) / len(t) > 0.95 and t.count("|") < 2 and "•" not in t and "·" not in t:
            return shorten(t)
    return ""


def github_trends(topic="github", searches=((7, 12, ""), (30, 12, ""))):
    """GitHub has no trending API, so: the most-starred repositories created in the last few weeks."""
    found = {}
    for days, n, extra in searches:
        since = (NOW - dt.timedelta(days=days)).date()
        q = urllib.parse.urlencode({"q": f"created:>{since} stars:>50 {extra}".strip(), "sort": "stars", "order": "desc", "per_page": 40})
        got = 0
        for r in json.loads(get("https://api.github.com/search/repositories?" + q))["items"]:
            d = r.get("description") or ""
            text = r["full_name"] + " " + d + " " + " ".join(r.get("topics", []))
            if r["id"] in found or len(d) < 25 or sum(c.isascii() for c in d) / len(d) < 0.9 or REPO_BLOCK.search(text):
                continue
            found[r["id"]] = r
            got += 1
            if got == n:
                break
    out = []
    for r in found.values():
        d, intro = shorten(r["description"].strip(), 170), readme_intro(r["full_name"])
        out.append(item(topic, "GitHub", r["name"], d, r["html_url"], when(r["created_at"]),
                        owner=r["owner"]["login"], stars=r["stargazers_count"], language=r["language"],
                        detail=intro if intro[:40].lower() != d[:40].lower() else ""))
    return out


def papers():
    out = []
    for p in json.loads(get("https://huggingface.co/api/daily_papers?limit=30")):
        q = p.get("paper", {})
        d = when(p.get("publishedAt") or q.get("publishedAt"))
        if q.get("id") and d:
            out.append((q.get("upvotes", 0), item("ai", "Hugging Face Papers", re.sub(r"\s+", " ", p.get("title") or q["title"]),
                       shorten(re.sub(r"\s+", " ", q.get("ai_summary") or q.get("summary", ""))),
                       "https://huggingface.co/papers/" + urllib.parse.quote(q["id"]), d, web_url(p.get("thumbnail")))))
    return [i for _, i in sorted(out, key=lambda x: -x[0])[:8]]


def devto():
    out = []
    for a in json.loads(get("https://dev.to/api/articles?tag=tutorial&top=14&per_page=30")):
        if BLOCK.search(a["title"]) or a.get("language", "en") != "en" or a.get("positive_reactions_count", 0) < 25:
            continue
        out.append(item("dev", "DEV Community", a["title"], shorten(a.get("description", "")), a["url"],
                        when(a["published_at"]), web_url(a.get("cover_image") or a.get("social_image"))))
    return out[:10]


def main():
    old = json.loads(OUT.read_text()) if OUT.exists() else {"items": []}
    film = lambda: github_trends("film", ((75, 6, "topic:comfyui"), (75, 6, "topic:ai-video")))
    jobs = [("GitHub", "github", github_trends), ("GitHub AI film", "film", film), ("Hugging Face Papers", "ai", papers), ("DEV Community", "dev", devto)]
    jobs += [(s["name"], s["topic"], lambda s=s: rss(s)) for s in CFG["feeds"]]
    items, status = {}, []
    with cf.ThreadPoolExecutor(8) as ex:
        for (name, topic, _), fut in zip(jobs, [ex.submit(j[2]) for j in jobs]):
            err = None
            try:
                got = fut.result()
            except Exception as e:
                got, err = [], f"{type(e).__name__}: {e}"[:160]
            for i in got:
                items.setdefault(i["id"], i)
            status.append({"name": name, "topic": topic, "count": len(got), "ok": err is None})
            print(f"{'ok  ' if err is None else 'FAIL'} {name:28} {len(got):3} {err or ''}")
    failed = {"GitHub" if s["name"].startswith("GitHub AI") else s["name"] for s in status if not s["ok"]}
    for i in old["items"]:
        if BLOCK.search(i["title"]) or any(s["name"] == i["source"] and s.get("block") and re.search(s["block"], i["title"], re.I) for s in CFG["feeds"]):
            continue  # filters may have been tightened since it was collected
        # GitHub is a live ranking, so only keep old repositories if the search itself failed.
        if (i["source"] != "GitHub" or "GitHub" in failed) and (NOW - when(i["date"])).days <= CFG["keep_days"]:
            items.setdefault(i["id"], i)
    if not items:
        sys.exit("Nothing collected; leaving the existing feed alone.")
    ordered = sorted(items.values(), key=lambda i: i["date"], reverse=True)[:240]
    OUT.write_text(json.dumps({"updated": NOW.isoformat(timespec="seconds"), "sources": status, "items": ordered}, ensure_ascii=False, indent=1))
    print(len(ordered), "posts written")


if __name__ == "__main__":
    main()
