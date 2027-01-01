# Spellcam

Cast spells at your webcam. Your index finger is the wand: draw a shape in the air and the spell appears over the camera picture.

| Spell | Gesture |
| --- | --- |
| Expecto Patronum | Draw a circle |
| Lumos | Point and hold still |
| Nox | Make a fist (while Lumos is lit) |
| Wingardium Leviosa | Draw a tick: swish, then flick up |
| Expelliarmus | Slash sideways, fast |
| Incendio | Draw a peak, like a flame |
| Protego | Hold up an open palm |
| Avada Kedavra | Draw a Z |
| Rasengan | Curl your fingers around an invisible ball |
| Kamehameha | Cup both hands together to charge, then thrust at the camera or pull them apart |

To draw, extend only your index finger and keep the others curled. Pause briefly when the shape is done.
Clicking a spell in the spellbook casts it without a gesture, and there is a mouse mode if you have no camera.

## Run it on your computer

Install [Node.js](https://nodejs.org), then in this folder run:

    npm start

and open http://localhost:8000. Opening `index.html` directly does not work, because browsers block the camera there.

## Put it online with GitHub Pages

In the repository on GitHub: **Settings → Pages → Deploy from a branch → main → / (root) → Save**.
After a minute or two it is live at `https://<your-username>.github.io/<repository>/`, including on phones.
On GitHub's free plan this needs a public repository.

## How it works

- `src/gestures.js`: turns hand positions into spells (poses, holds, two-handed moves)
- `src/strokes.js`: recognises the shape you drew
- `src/effects.js`, `src/stag.js`: the visuals
- `src/audio.js`: the sounds
- `src/main.js`: camera, interface and main loop

`npm test` checks the gesture recognition. Hand tracking is [MediaPipe](https://ai.google.dev/edge/mediapipe) (Apache 2.0) and the font is IM Fell English (SIL OFL); both are in `vendor/`, so nothing is fetched from other sites. Video is processed in the browser and never uploaded.

A fan project, not affiliated with the owners of Harry Potter, Naruto or Dragon Ball.
