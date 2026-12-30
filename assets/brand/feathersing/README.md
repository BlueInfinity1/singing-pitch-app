# FeatherSing - brand assets

The FeatherSing mark pairs a feather with one floating eighth note. Light and dark assets use the same palette and typeface.

The symbol combines a feather, a short pitch tail and one large, floating eighth note with its own stem and flag. Keep the note separate from the tail. Keep the original proportions. All logo lettering is outlined; no installed font or external resource is required to display the SVG masters.

## Choose an asset

| Use | File |
|---|---|
| Dark background | `svg/feathersing-logo-on-dark.svg` |
| Light background | `svg/feathersing-logo-on-light.svg` |
| Single ink | `svg/feathersing-logo-mono-ink.svg` |
| White knockout | `svg/feathersing-logo-mono-white.svg` |
| Logo plus proposed slogan | Corresponding `feathersing-lockup-*.svg` |
| Symbol without wordmark | Corresponding `feathersing-symbol-*.svg` |
| Dark application icon | `svg/feathersing-app-icon.svg` |
| Light application icon | `svg/feathersing-app-icon-light.svg` |
| Optical 16-31 px icon | Corresponding `*-micro.svg` |
| Windows ICO, 7 embedded sizes | `feathersing.ico` |
| Shareable dark/light overview | `png/feathersing-brand-preview-both.png` |

The `png/` folder includes transparent wide logos and dark/light icons at 16, 24, 32, 48, 64, 128, 256, 512 and 1024 pixels. The 16- and 24-pixel exports use optical artwork with simpler feather details and a stronger note stem. The Windows ICO uses the dark icon and its optical small frames.

SVG logo files have transparent backgrounds. App icons and presentation boards have designed backgrounds. Preserve the SVG viewBox and aspect ratio. Use the dark-background logo on a dark surface and the light-background logo on a light surface.

## Typography and color

Manrope is supplied in `fonts/`, with its SIL Open Font License 1.1. Keep `OFL-Manrope.txt` with distributed font files. Source: [Google Fonts / Manrope](https://github.com/google/fonts/tree/main/ofl/manrope).

`tokens.json` contains the palette, typography, sizes and semantic roles for both themes. `tokens.css` exports the same values. Applying `data-fs-theme="light"` or `data-fs-theme="dark"` selects the proposed semantic roles when the CSS is deliberately integrated. These files do not change the application on their own.

`contrast-check.json` records calculated sRGB text/background contrast. Decorative separators and the full interface still need context-specific interaction and accessibility review during implementation.
