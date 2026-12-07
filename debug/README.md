# Debug pages and URL parameters

Start the local server with `npm start`. The debug pages are available from the Vite server and are excluded from the production build.

## Standalone previews

| Page | Local URL | Controls |
| --- | --- | --- |
| Radar model and direction | [radar.html](http://127.0.0.1:5173/debug/radar.html) | Bearing sets the compass direction (0–360°). Search sweep toggles the scan. Hide sleigh simulates the paused state. Rotation uses Euler YXZ angles in degrees; position uses radar-model world units. Reset buttons restore the defaults. |
| Goose flight and landing | [goose.html](http://127.0.0.1:5173/debug/goose.html) | Drag to orbit the camera; use the mouse wheel to zoom. The preview loops through flight, landing and chase behavior. |

The radar position defaults are X `0.10`, Y `-0.20`, Z `0.00`; each axis can be adjusted from `-2.5` to `2.5`. Rotation defaults are X `10°`, Y `33°`, Z `10°`.

## Game URL parameters

Open these on the local game at `http://127.0.0.1:5173/`:

| Parameter | Effect |
| --- | --- |
| `?debug=maps` | Opens the map picker for checking the districts, intro and outro. |
| `?map=<id>` | Starts directly in a district and rotates the campaign order from that district. Valid IDs: `harbor`, `baana`, `kamppi`, `central-station`, `aleksanterinkatu`, `senate-square`. `esplanadi` is an alias for `aleksanterinkatu`. |
| `?weather=clear`, `?weather=rain`, `?weather=snow` | Forces weather for map previews. |
| `?demo=victory` | In Vite development mode, opens the victory outro after assets load. |
| `?demo=duster-explosion` | Plays the Dacia Duster explosion demo when the harbor level starts. |
| `?teaser` | Plays the 30-second cinematic teaser. Development preview only. |
| `?promo` | Opens the scripted replay gallery. Development preview only. |
| `?promo=<take-id>` | Opens a specific replay; IDs are listed in [the teaser and replay notes](../docs/promo-teaser.md). |
| `&camera=directed`, `&camera=side`, `&camera=wide` | Selects the replay camera angle. Used with `?promo=<take-id>`. |
| `&clean` | Hides the replay gallery controls for a clean preview. Used with `?promo=<take-id>`. |

The teaser and replay previews remain available from the local dev server. Their code, audio, preview images and CSS are not included in the production build.
