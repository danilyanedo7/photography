# Photographs by Edo Danilyan

The portfolio holds 598 photographs in 18 series, from alpine ridges and Javanese coastlines to winter towns, night markets, climbing walls and fieldwork.

**[danilyanedo7.github.io/photography](https://danilyanedo7.github.io/photography/)**

## The site

The home page is a wall of photographs. Every series contributes four frames, and its strongest frame is shown large, alternating left and right down the page. Hovering a photograph brings its series forward and names it in the header. Clicking opens that series at that exact frame.

A series page shows one photograph per screen. Visitors move from frame to frame by scrolling, swiping or pressing the arrow keys. A numbered frame index jumps anywhere in the series, an overview lays the whole series out as a contact sheet, and the last screen leads into the next series.

The interface stays out of the way: one typeface (Archivo, self-hosted), one neutral ground, a dark mode that follows the system setting, and only two links in the header, Work and Contact.

## How it is built

The site is plain static HTML with no framework and nothing rendered in the browser. A single script, `build.mjs`, reads a folder of original exports and writes the finished site into `docs/`, which GitHub Pages serves as is.

The folder structure is the content model. A folder named `06-Cities-and-Architecture` becomes the sixth series, titled "Cities and Architecture", and the leading number of each file sets the order of the photographs. A name that starts with `_` is left out.

Each photograph is published as WebP at 480, 960 and 1600 pixels wide, and the browser loads the smallest size that stays sharp on the screen in use. The encoder applies light output sharpening after resizing, keeps the Display P3 colour profile of the exports, and writes the copyright into every file as XMP. Camera data and GPS location are not carried over. The build only re-encodes photographs that are new or changed.

The full-resolution originals (about 2 GB) are not in this repository. Only the web copies are, about 400 MB in total.

## Repository

```
build.mjs           generator: pages and images
serve.mjs           local preview server that behaves like GitHub Pages
site.config.json    name, contact link, address, and the frames chosen for the home page
src/                stylesheet, script and typeface
docs/               the generated site, served by GitHub Pages
```

## Reference

| Command | Result |
|---|---|
| `npm run build` | regenerates `docs/` from the originals |
| `npm run dev` | builds, then serves the site at `http://localhost:4321` |

`site.config.json` holds the site name, the contact link, the public address and an optional custom domain (`cname`). Its `series` section is keyed by folder name. There, `home` lists the four frames shown on the home page (the first is shown large), `cover` sets the frame used for link previews and the next-series screen, and `title` and `slug` override the title and the URL.

## Rights

All photographs are © Edo Danilyan, all rights reserved. They may not be copied, reused or republished without written permission. The site blocks right-click saving, dragging and long-press saving, but it cannot stop a screenshot; the embedded copyright notice travels with any copy.

Licensing and commission requests go through the contact form at [edodanilyan.com](https://edodanilyan.com/#contact).
