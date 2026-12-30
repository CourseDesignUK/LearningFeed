import datetime as dt, email.utils, pathlib, sys, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import collect as c

D = email.utils.format_datetime(c.NOW - dt.timedelta(hours=3))
RSS = f"""<rss xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>macOS 27.3 adds a feature &amp;amp; more</title><link>https://e.com/a?x=1&amp;y=2</link><pubDate>{D}</pubDate>
<description><![CDATA[<p>Apple&#8217;s <b>Mac</b> update.</p><script>bad()</script>]]></description><media:content url="https://e.com/a.jpg" medium="image"/></item>
<item><title>Best Mac deals: $100 off</title><link>https://e.com/b</link><pubDate>{D}</pubDate></item>
<item><title>Mac rumor: new colours</title><link>https://e.com/c</link><pubDate>{D}</pubDate></item>
<item><title>iPhone case review</title><link>https://e.com/d</link><pubDate>{D}</pubDate></item>
<item><title>Mac link trick</title><link>javascript:alert(1)</link><pubDate>{D}</pubDate></item>
<item><title>Old Mac story</title><link>https://e.com/e</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>
<item><title>Turn a Mac mini into a server</title><link>https://e.com/f</link><pubDate>{D}</pubDate>
<content:encoded><![CDATA[<img src="/pic.png"><p>How to</p>]]></content:encoded></item>
</channel></rss>"""
ATOM = f"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Entry</title><link rel="alternate" href="https://e.com/z"/>
<published>{c.NOW.isoformat()}</published><summary type="html">&lt;p&gt;Hello &lt;em&gt;there&lt;/em&gt;&lt;/p&gt;</summary></entry></feed>"""


class Feeds(unittest.TestCase):
    def test_rss(self):
        got = c.parse_feed(RSS, {"name": "S", "topic": "mac", "require": r"\bmac\b|macos", "block": "rumou?r"})
        self.assertEqual([i["url"] for i in got], ["https://e.com/a?x=1&y=2", "https://e.com/f"])
        self.assertEqual(got[0]["title"], "macOS 27.3 adds a feature & more")
        self.assertEqual(got[0]["summary"], "Apple’s Mac update.")
        self.assertEqual(got[0]["image"], "https://e.com/a.jpg")
        self.assertEqual((got[1]["topic"], got[1]["image"]), ("mini", "https://e.com/pic.png"))

    def test_gzip(self):
        import gzip, io
        from unittest import mock
        with mock.patch("urllib.request.urlopen", return_value=io.BytesIO(gzip.compress(b"<rss/>"))):
            self.assertEqual(c.get("https://e.com"), b"<rss/>")

    def test_atom(self):
        got = c.parse_feed(ATOM, {"name": "S", "topic": "ai"})
        self.assertEqual((got[0]["url"], got[0]["summary"]), ("https://e.com/z", "Hello there"))

    def test_videos(self):
        from unittest import mock
        x = f"""<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
        <entry><yt:videoId>abcdefghijk</yt:videoId><title>Light a scene #shorts</title><link rel="alternate" href="https://www.youtube.com/shorts/abcdefghijk"/>
        <author><name>Studio</name></author><published>{c.NOW.isoformat()}</published><media:group><media:description>How to. https://x.com</media:description></media:group></entry></feed>"""
        ch = {"name": "Studio", "topic": "film", "id": "UC" + "a" * 22}
        with mock.patch.object(c, "get", side_effect=lambda u: x):
            got = c.videos(ch)
            self.assertEqual((len(got), got[0]["video"], got[0]["short"], got[0]["title"]), (1, "abcdefghijk", True, "Light a scene"))
            with self.assertRaises(ValueError):
                c.videos({**ch, "name": "Someone else"})

    def test_summary_checks(self):
        import summarise as s
        src = "Acme released a tool in 2026 that trains models 3 times faster on ordinary laptops for students and hobbyists."
        ok = '{"what": "A new tool that speeds up training on normal laptops.", "why": "It helps students."}'
        self.assertEqual(s.check(ok, src)["what"], "A new tool that speeds up training on normal laptops.")
        self.assertIsNone(s.check('{"what": "A tool that is 90 times faster than before.", "why": ""}', src))
        self.assertIsNone(s.check('{"what": "' + src + '", "why": ""}', src))
        self.assertIsNone(s.check("not json", src))

    def test_shorten(self):
        self.assertLessEqual(len(c.shorten("word " * 200)), 301)
        self.assertEqual(c.shorten("A fact. The post A fact appeared first on Site."), "A fact.")


if __name__ == "__main__":
    unittest.main()
