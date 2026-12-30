# Learning Feed

A swipeable, full-screen feed of educational posts only: GitHub trends, Mac news, developer news, AI news, AI film-making (including cinematography and ComfyUI) and tips for the M4 Mac mini. No accounts, API keys or running costs.

## Switch it on

1. In **Settings > Pages**, set **Source** to **GitHub Actions**. On a free plan the repository must be public.
2. In **Actions > Collect and publish**, choose **Run workflow**.

It then collects new posts every four hours.

## Change it

- `scripts/sources.json`: add or remove sources, and edit the words that filter out deals, rumours and adverts.
- `site/data/tips.json`: the Mac, film-making and ComfyUI tips.
- `site/`: the page itself.

Saved posts, read posts and hidden sources stay in your browser.

## Run it on your Mac

    python3 scripts/collect.py
    python3 -m http.server -d site 8000

Then open http://localhost:8000. Run the tests with `python3 -m unittest discover tests`.

Posts are short extracts that link to the original article. The font is Schibsted Grotesk, under the licence in `site/fonts`.
