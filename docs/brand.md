# Trafind brand

Trafind joins "trade" and "find". In the logo, the bar of the T is a robot's
visor and the stem is a trading candle. The eyes look aside because the robot is
searching.

## Logo files

| File | Use |
| --- | --- |
| `apps/web/public/brand/trafind-logo.svg` | On light backgrounds |
| `apps/web/public/brand/trafind-logo-dark.svg` | On dark backgrounds |
| `apps/web/src/app/icon.svg` | Square icon |
| `apps/web/src/app/favicon.ico`, `apple-icon.png` | Browser tab and phone icons |

`apps/web/src/components/brand/logo.tsx` draws the logo inside the app. Change all
of these together.

- Keep free space around the logo, at least as wide as one eye.
- Use the square icon below 20 px in height. The letters are too small there.
- Don't stretch it, recolour it, or move the eyes.

## Colours

| Name | Value | Use |
| --- | --- | --- |
| Night | `#12303f` | Logo, text on the sky, icon background |
| Petrol | `#0f5c6e` | Buttons and links in light mode, the candle |
| Mint | `#7be3d0` | The eyes; buttons and links in dark mode |
| Lagoon | `#98d3d3` to `#cdeae6` | Page background in light mode |
| Deep water | `#0b202b` to `#123543` | Page background in dark mode |
| Paper | `#fffdf8` | Panels in light mode, the logo on dark |
| Desk wood | `#d79a5b` | The office floor |

The values in use are the variables at the top of `apps/web/src/app/globals.css`,
each with its light and dark value.

Brand colours never mean profit or loss. Green and red are for prices, the mood
dots have their own colours, and each employee keeps theirs.
