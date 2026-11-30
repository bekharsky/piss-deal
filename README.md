# Piss Deal

**[Play in your browser](https://bekharsky.github.io/piss-deal/)**

A drone knocks Santa’s sleigh apart over Helsinki on Christmas Eve. You play Bad Bad Boy, the city’s famously mischievous sculpture. Recover all six pieces, fend off barnacle geese with a well-aimed spray, and get Santa back in the air.

## The route

West Harbor → Baana Run → Amos Rex → Central Station → Aleksanterinkatu → Senate Square

- **Search the districts.** The radar in the top-left highlights a broad direction toward the hidden part. Geese guard each hiding place and can intercept you on the way. Look for the glowing pedestal.
- **Run the routes.** In Baana and Aleksanterinkatu, the part waits at the finish. Change lanes to dodge roadworks, cyclists, and scooters. On Aleksanterinkatu, a seagull chases you when a tram is about to catch up on your track. When the gull banks toward the center, move off the rails.
- **Finish the sleigh.** Each piece fits into place in a short assembly scene. Once you have all six, watch Santa take off from Senate Square, then see and share your score.

## Controls

| Action | Keyboard and mouse | Touchscreen |
| --- | --- | --- |
| Move and aim in arenas | **WASD** to move, mouse to aim. With arrow keys, **← / →** turn and **↑ / ↓** move forward and back. | Left joystick moves. Drag the right control to turn while firing. |
| Steer on running levels | **A / D** or **← / →** change lanes. **W / ↑** accelerates, **S / ↓** brakes. | Left joystick changes lanes horizontally and controls speed vertically. |
| Spray | Left-click or press **Space**. Hold for more range. | Tap or hold the right spray control. |
| Pause | **Esc** | Pause button |

The spray automatically aims at a seagull in front of you while you fire. On phones, turn the screen sideways. Sound starts with Play. Use the speaker icon in the lower-left corner to mute or unmute at any time.

## Run locally

Use Node.js 22, the version used by CI.

```sh
npm ci
npm start
```

Open [the local game](http://127.0.0.1:5173/). The [Debug Maps menu](http://127.0.0.1:5173/?debug=maps) opens the intro, any of the six maps, or the outro directly.

- `npm test` runs the test suite.
- `npm run build` builds the static site into `dist/`.
- `npm run preview` serves the production build locally.

The browser game uses JavaScript, Three.js, and Vite. Its code lives in [src/](./src/), with separate directories for maps, actors, combat, runner logic, cinematics, and UI. The online leaderboard runs on Cloudflare Workers. [Leaderboard setup](./worker/README.md) · [Development notes](./docs/gameplay-and-development-notes.md)

## Credits

The original *Bad Bad Boy* sculpture is by **Tommi Toija**. The source 3D model was posted by **Ari Savolainen**. Piss Deal is an independent game and claims no rights in the original sculpture or the source model. [Full model, sound, and music credits](./CREDITS.md) · [In-game credits](https://bekharsky.github.io/piss-deal/credits.html)
