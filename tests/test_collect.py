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

    def test_shorten(self):
        self.assertLessEqual(len(c.shorten("word " * 200)), 301)
        self.assertEqual(c.shorten("A fact. The post A fact appeared first on Site."), "A fact.")


if __name__ == "__main__":
    unittest.main()
