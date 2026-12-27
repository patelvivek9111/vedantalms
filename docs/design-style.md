# MySl8te visual style

The look introduced on the public landing page. It is opt-in: nothing changes on a page until its
outer element has the `ms-theme` class.

| What | Where |
| --- | --- |
| Colour tokens, font, `.ms-display`, focus rings | `frontend/src/styles/msTheme.css` |
| Class strings for text, buttons, inputs, layout | `frontend/src/styles/ms.ts` |
| Tailwind names (`bg-ms-page`, `text-ms-ink`, ...) | `frontend/tailwind.config.js` |
| Reference pages | `frontend/src/pages/LandingPage.tsx` (public), `frontend/src/pages/FindSchool.tsx` (task page) |

## Existing pages: recolour, do not redesign

When an existing page moves to this style, change three things only:

1. The background: plain white in light mode, dark in dark mode. Remove gradients and glows.
2. The font.
3. The colour of elements such as text boxes, buttons, links, icons and lines.

Everything else stays: layout, columns, content, wording, images, animations, sizes and corner shapes. Do not remove, move or reword
anything unless that was asked for. `frontend/src/pages/Login.tsx` is the example to follow. The type, shape, layout and word rules
below are for new pages, or for a page someone asked to have redesigned.

`FloatingLabelInput` and `FloatingLabelPasswordInput` pick up the colours on their own inside `.ms-theme`.

## Using it on a page

```tsx
import { ms } from '../styles/ms';
import '../styles/msTheme.css';

<div className="ms-theme bg-ms-page text-ms-ink">
  <h1 className={ms.h2}>Gradebook</h1>
  <button className={ms.btnPrimary}>Add assignment</button>
</div>
```

Dark mode is handled by the tokens, so `dark:` variants are not needed for `ms-*` colours.

## Colour

| Token | Light | Use |
| --- | --- | --- |
| `page` | `#ffffff` | Main surface |
| `sunk` | `#ecf2f2` | Second surface: side panels, alternate sections |
| `line` | `#cfdbdc` | Table and list rules, input borders |
| `ink` / `muted` | `#0d262e` / `#4a6067` | Text / supporting text |
| `accent` | `#0e4e5e` | Default buttons, links, focus |
| `field` / `field-deep` | `#0b3b48` / `#082d37` | Public landing page only: navigation, page opening, footer |
| `gilt` / `gilt-soft` | `#e2bc62` / `#faf0d5` | From the emblem. The one thing to press on a dark field, or the one cell to notice |

- Gilt marks one thing per view. Do not use it for text on a light surface; the contrast is too low.
- Red, green and amber stay reserved for errors, success and warnings.
- No gradients, glows or blurred backgrounds.
- Signed-in pages add `.ms-app` next to `.ms-theme`, which makes `accent` follow the school's own colour
  (`--brand-*`). A school still on the stored default `#4F46E5` counts as not having chosen one and gets
  MySl8te teal (`resolveBrandPrimary`). Page roots also add `.ms-app-page`. The dashboard is the reference.

## Type

- One family, Anek Latin. Headings and large numbers use its narrow cut (`.ms-display`); text uses normal width.
- Sister fonts from the same family cover Devanagari, Gujarati and other Indian scripts if they are needed later.
- Cinzel is only for the MYSL8TE wordmark.
- Text is 16 to 17px, never below 15px. Sentence case; no small spaced-out capitals above headings.
- Use `tabular-nums` wherever numbers line up in columns.

## Shape and layout

- Buttons and inputs use a 6px radius, sheets and dialogs 8px. No pills.
- Group with space, a surface change or a table rule. Avoid boxed cards inside boxed cards.
- Show real product content (a table, a code, a record) instead of an icon in a tinted square.
- Content width is 1240px (`ms.container`).

## Task pages

For new pages where people do something, follow `FindSchool.tsx`:

- One plain `page` background from top to bottom: white in light mode, dark in dark mode, following the mode the person chose.
  No coloured band; that belongs to the public landing page. A `line` rule separates the navigation from the page.
- The work sits on one outlined `ms.sheet`, with the main control first and its results directly under it.
- Results are `ms.listRow` rows divided by rules, not separate cards. Long names wrap; they are not cut off.
- Empty, loading and error messages appear where the results would be, and say what to do next.

## Motion

- Motion shows cause and effect, such as an assignment being submitted and the teacher's count changing. Text does not fade in on scroll.
- The page must be complete without it. Respect `prefers-reduced-motion`.
- Load GSAP on demand, as in `frontend/src/pages/landing/useLandingMotion.ts`.

## Words

Short, plain sentences that say what the product does. Sample data is labelled as a sample.
MySl8te serves schools and colleges: avoid class levels, year names and other wording that fits only one.
