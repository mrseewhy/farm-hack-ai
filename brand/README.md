# FarmHack AI brand guide

![FarmHack AI on light and dark backgrounds, with app and profile icons](preview.png)

For a presentation, flyer or website, start with the [full logo](logos/farmhack.svg). The lettering is already drawn as vector paths, so the logo works without installing a font. Use a transparent PNG if the destination does not support SVG.

## Choose a file

| Placement | Editable vector | Transparent PNG |
| --- | --- | --- |
| Full logo on a light background | [SVG](logos/farmhack.svg) | [2800 × 400](logos/farmhack.png) |
| Full logo on a dark background | [SVG](logos/farmhack-dark.svg) | [2800 × 400](logos/farmhack-dark.png) |
| Symbol on a light background | [SVG](logos/farmhack-mark.svg) | [1000 × 1000](logos/farmhack-mark.png) |
| Symbol on a dark background | [SVG](logos/farmhack-dark-mark.svg) | [1000 × 1000](logos/farmhack-dark-mark.png) |

For WhatsApp, upload [profile.png](icons/profile.png) at 1024 × 1024. The extra space around the leaf keeps it inside a circular crop. For phone and browser icons, use the [icon files](icons/).

## Colours

| Element | On light surfaces | On dark surfaces | App and profile icons |
| --- | --- | --- | --- |
| Background | White `#FFFFFF` | Deep green `#121713` | Forest green `#236B45` |
| F-shaped stem | `#236B45` | `#78C99A` | `#FFFFFF` |
| Small leaf | `#60AE54` | `#BBF47E` | `#BBF47E` |
| FarmHack | `#18231B` | `#F1F5EF` | Omitted |
| AI | `#236B45` | `#78C99A` | Omitted |

The full logos and standalone symbols have transparent backgrounds. Reserve the brighter greens for the small leaf. Keep the two shapes separate so the gap that suggests a leaf vein stays visible.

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

1. Create a transparent **700 × 100** frame. Use the top-left corner as the origin, with x increasing to the right and y increasing downwards.
2. Place [the 100 × 100 symbol](logos/farmhack-mark.svg) at **x 0, y 0**. Preserve its artboard when importing. The visible stem starts at x 5, y 3.
3. Import [the original logo](logos/farmhack.svg) at its native size on a separate layer. Ungroup it and keep the two lettering paths in their original positions. These paths contain “FarmHack” and “AI”. The lettering group has an origin of **x 118, y 85**. This is the baseline origin, not the top-left corner of the visible letters.
4. Apply the colours from the table. Leave at least **50 units** of clear space around the full frame when placing it in a layout. Scale the frame and clear space together.
5. Export the frame as SVG, or export a transparent PNG at 4× for 2800 × 400. Keep the 7∶1 ratio and avoid trimming the transparent edges.

### Rebuild the lettering from the font

Install the variable TrueType file and set the text to **FarmHack AI**. Use a font size of 100 units, weight 760, width 100% and optical size 35. Disable automatic optical sizing and pair kerning. Set tracking to **−3.7%** of the font size (−0.037 em). After the tracked advance of the lowercase k, add 20 units before the A instead of inserting a normal space.

For an exact match, place each glyph at the following **baseline origins** in the 700 × 100 frame. All letters share **y 85**. These coordinates already include the tracking and extra space.

| Letter | F | a | r | m | H | a | c | k | A | I |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| x | 118 | 171.8 | 225.9 | 265.1 | 354.4 | 421 | 475.1 | 527.5 | 602.1 | 667.7 |

Convert the letters to outlines. Overlay the result on the original SVG to check alignment, especially the curved k and the gap before AI.

### Rebuild the symbol and icons

The symbol uses two filled paths without strokes. To recreate it from scratch, save the following as an SVG and open it in a vector editor.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <path fill="#236B45" d="M5 97V50Q5 3 55 3H95Q94 34 60 34H52C33 34 19 47 10 68Q23 50 36 46V66Q36 94 5 97Z"/>
  <path fill="#60AE54" d="M43 75Q43 42 76 42H88Q87 75 56 75Z"/>
</svg>
```

For each icon, use the icon colours above. Place the original 100 × 100 symbol frame on a square green background using the offsets below, then resize the entire square to the export size.

| Output | Square side | Symbol x and y | Corner radius | Export |
| --- | ---: | ---: | ---: | --- |
| Browser | 130 | 15 | 31 | [SVG](icons/favicon.svg) or [ICO](icons/favicon.ico) at 16, 32, 48 and 64 px |
| Apple and web app | 156 | 28 | 0 | [180 px](icons/apple-icon.png), [192 px](icons/icon-192.png), [512 px](icons/icon-512.png) |
| WhatsApp and social profiles | 180 | 40 | 0 | [1024 px](icons/profile.png) |

The website loads its own copies from `public/brand/`, `public/favicon.svg`, `app/favicon.ico` and `app/fonts/`. Editing this kit alone leaves the website unchanged.
