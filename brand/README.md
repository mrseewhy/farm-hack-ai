# Vunata brand guide

![Vunata on light and dark backgrounds, with app and profile icons](preview.png)

For a presentation, flyer or website, start with the [full logo](logos/vunata.svg). The lettering is already drawn as vector paths, so the logo works without installing a font. Use a transparent PNG if the destination does not support SVG.

## Name

Write the name as **Vunata**, with one capital and no “AI” suffix. *Vuna* means to harvest or reap in Bantu languages such as Swahili and Zulu. The *-ta* ending is invented. The product was called FarmHack AI until December 2026.

## Choose a file

| Placement | Editable vector | Transparent PNG |
| --- | --- | --- |
| Full logo on a light background | [SVG](logos/vunata.svg) | [1800 × 400](logos/vunata.png) |
| Full logo on a dark background | [SVG](logos/vunata-dark.svg) | [1800 × 400](logos/vunata-dark.png) |
| Symbol on a light background | [SVG](logos/vunata-mark.svg) | [1000 × 1000](logos/vunata-mark.png) |
| Symbol on a dark background | [SVG](logos/vunata-dark-mark.svg) | [1000 × 1000](logos/vunata-dark-mark.png) |

For WhatsApp, upload [profile.png](icons/profile.png) at 1024 × 1024. The extra space around the leaf keeps it inside a circular crop. For phone and browser icons, use the [icon files](icons/).

## Colours

| Element | On light surfaces | On dark surfaces | App and profile icons |
| --- | --- | --- | --- |
| Background | White `#FFFFFF` | Deep green `#121713` | Forest green `#236B45` |
| Large leaf | `#236B45` | `#78C99A` | `#FFFFFF` |
| Small leaf | `#60AE54` | `#BBF47E` | `#BBF47E` |
| Lettering | `#18231B` | `#F1F5EF` | Omitted |

The full logos and standalone symbols have transparent backgrounds. Reserve the brighter greens for the small leaf. Keep the two leaves separate so the gap between them stays visible.

## Fonts

Use **Bricolage Grotesque** for the logo and English headings. The logo uses a heavier weight and tighter spacing than the headings.

| Use | File | Settings |
| --- | --- | --- |
| Desktop design tools | [Variable TrueType font](fonts/BricolageGrotesque-Latin-Variable.ttf) | Weight 760, optical size 35, width 100%, upright |
| Original logo font source | [Variable WOFF2](fonts/bricolage-grotesque-latin-standard-normal.woff2) | Same three axes as the desktop font |
| English web headings | [Web WOFF2](fonts/bricolage-grotesque.woff2) | Weight 600. This smaller file only varies weight. |

The files use the Latin subset from Fontsource's Bricolage Grotesque package, version 5.3.2. Include the [SIL Open Font License](fonts/bricolage-grotesque-OFL.txt) when sharing the fonts. For body copy, forms and Yoruba, Hausa or Igbo headings, use the system sans-serif stack for broader character coverage.

## Recreate the logo

### Reassemble the original artwork

1. Create a transparent **450 × 100** frame. Use the top-left corner as the origin, with x increasing to the right and y increasing downwards.
2. Place [the 100 × 100 symbol](logos/vunata-mark.svg) at **x 0, y 0**. Preserve its artboard when importing. The large leaf starts at x 3, y 5.
3. Import [the original logo](logos/vunata.svg) at its native size on a separate layer. Keep the lettering path in its original position. It has an origin of **x 118, y 85**. This is the baseline origin, not the top-left corner of the visible letters.
4. Apply the colours from the table. Leave at least **50 units** of clear space around the full frame when placing it in a layout. Scale the frame and clear space together.
5. Export the frame as SVG, or export a transparent PNG at 4× for 1800 × 400. Keep the 4.5∶1 ratio and avoid trimming the transparent edges.

### Rebuild the lettering from the font

Install the variable TrueType file and set the text to **Vunata**. Use a font size of 100 units, weight 760, width 100% and optical size 35. Disable automatic optical sizing and pair kerning. Set tracking to **−3.7%** of the font size (−0.037 em).

For an exact match, place each glyph at the following **baseline origins** in the 450 × 100 frame. All letters share **y 85**. These coordinates already include the tracking.

| Letter | V | u | n | a | t | a |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| x | 118 | 180.9 | 238.2 | 296.3 | 350.3 | 385.9 |

Convert the letters to outlines. Overlay the result on the original SVG to check alignment, especially the spacing between V and u.

### Rebuild the symbol and icons

The symbol uses two filled paths without strokes. To recreate it from scratch, save the following as an SVG and open it in a vector editor.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <path fill="#236B45" d="M3 5Q42 8 48 52V96Q8 74 3 5Z"/>
  <path fill="#60AE54" d="M56 96V62Q60 26 97 17Q95 72 56 96Z"/>
</svg>
```

For each icon, use the icon colours above. Place the original 100 × 100 symbol frame on a square green background using the offsets below, then resize the entire square to the export size.

| Output | Square side | Symbol x and y | Corner radius | Export |
| --- | ---: | ---: | ---: | --- |
| Browser | 130 | 15 | 31 | [SVG](icons/favicon.svg) or [ICO](icons/favicon.ico) at 16, 32, 48 and 64 px |
| Apple and web app | 156 | 28 | 0 | [180 px](icons/apple-icon.png), [192 px](icons/icon-192.png), [512 px](icons/icon-512.png) |
| WhatsApp and social profiles | 180 | 40 | 0 | [1024 px](icons/profile.png) |

The website loads its own copies from `public/brand/`, `public/favicon.svg`, `app/favicon.ico` and `app/fonts/`. Editing this kit alone leaves the website unchanged.
