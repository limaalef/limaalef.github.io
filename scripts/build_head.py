#!/usr/bin/env python3
"""Gera o trecho comum do <head> de todas as páginas.

Cada página declara só o que é dela, em uma linha:
    <!--head {"title": "...", "css": ["css/theme.css"], ...}-->
e o script escreve o resto até <!--/head-->. Não edite o trecho gerado.

Uso:  python3 scripts/build_head.py           atualiza as páginas
      python3 scripts/build_head.py --check   só acusa páginas desatualizadas
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "The Sports Archive"
ANALYTICS_ID = "G-JJZTBEGJ91"
BLOCK = re.compile(r"([ \t]*<!--head (\{.*?\})-->\n).*?([ \t]*<!--/head-->)", re.S)


def render(c):
    viewport = "width=device-width, initial-scale=1.0, " + ("maximum-scale=1, " if c.get("noZoom") else "") + "viewport-fit=cover"
    out = [
        '<meta charset="UTF-8">',
        f'<meta name="viewport" content="{viewport}">',
        '<meta name="color-scheme" content="light dark">',
        '<meta name="theme-color" content="#f5f4f0" media="(prefers-color-scheme: light)">',
        '<meta name="theme-color" content="#131313" media="(prefers-color-scheme: dark)">',
        '<meta name="mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-capable" content="yes">',
        f'<meta name="apple-mobile-web-app-title" content="{c.get("appTitle", SITE)}">',
        '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
        f'<title>{c["title"]}</title>',
    ]
    out += [f'<meta name="{k}" content="{c[k]}">' for k in ("description", "robots", "keywords") if k in c]
    out.append('<meta name="author" content="@limaalef">')
    if "ogTitle" in c:
        title, desc = c["ogTitle"], c.get("ogDescription", c.get("description", ""))
        url = c.get("ogUrl", "https://thesportsarchive.org/")
        image = c.get("ogImage", "https://thesportsarchive.org/banner.png")
        og = {"type": "website", "url": url, "title": title, "description": desc, "image": image,
              "image:width": "763", "image:height": "241", "site_name": c.get("appTitle", SITE), "locale": "pt_BR"}
        tw = {"card": "summary_large_image", "url": url, "title": title, "description": desc, "image": image,
              "creator": "@limaalef", "site": "@limaalef"}
        out += [f'<meta property="og:{k}" content="{v}">' for k, v in og.items()]
        out += [f'<meta name="twitter:{k}" content="{v}">' for k, v in tw.items()]
    out += [
        '<link rel="icon" type="image/png" href="/icons/favicon-96x96.png" sizes="96x96">',
        '<link rel="icon" type="image/svg+xml" href="/icons/favicon.svg">',
        '<link rel="shortcut icon" href="/icons/favicon.ico">',
        '<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png">',
        '<link rel="manifest" href="/icons/site.webmanifest">',
    ]
    out += [f'<link rel="stylesheet" href="{h}">' for h in c.get("css", [])]
    if c.get("analytics"):
        out += [
            f'<script async src="https://www.googletagmanager.com/gtag/js?id={ANALYTICS_ID}"></script>',
            "<script>window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} "
            f"gtag('js', new Date()); gtag('config', '{ANALYTICS_ID}');</script>",
        ]
    return "".join(f"    {line}\n" for line in out)


def main():
    check, stale = "--check" in sys.argv, []
    for page in sorted([*ROOT.glob("*.html"), *ROOT.glob("programs/*.html")]):
        old = page.read_text(encoding="utf-8")
        new = BLOCK.sub(lambda m: m[1] + render(json.loads(m[2])) + m[3], old, count=1)
        if new != old:
            stale.append(str(page.relative_to(ROOT)))
            if not check:
                page.write_text(new, encoding="utf-8")
    print(("Desatualizadas: " if check else "Atualizadas: ") + (", ".join(stale) or "nenhuma"))
    return 1 if check and stale else 0


if __name__ == "__main__":
    sys.exit(main())
