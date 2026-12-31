# Rules for coding agents

Agents Office shows AI agents at work in a 3D office. It is a local Python server (standard library only) with a three.js page in `web/`. This repository is public, and a push to `main` puts the website and its demo online.

## Always

- Work on a new branch from the latest `main`. Never push to `main` and never merge without a clear yes from the maintainer.
- Leave changes that are not committed and not yours alone, and mention them.
- No packages, external files or other three.js version in the app. Tools for pictures and measurements stay outside the repository.
- No names of clients, people or private projects, no private paths, addresses or links to conversations. That counts for code, pictures, commits and pull requests. Turn on the scan with `git config core.hooksPath .githooks`.
- Code, comments and the changelog are in English. Texts on the screen are in English and in Dutch (`web/locales/nl.json`).

## Running and testing

- Try things only with `python3 server.py --demo --port 8799`. Port 8765 may be somebody's own office: never stop it.
- `python3 -m pytest -q` passes completely and the browser console shows no errors.
- Check privacy mode, the replay, the presentation and both languages after a change to the page.
- `site/build.py` looks for exact pieces of text in `web/app.js` and `web/js`. If a test of the site fails after an edit there, update both.

## The picture

- An effect stays only if it shows sooner who works and who waits for you, or if it gives depth.
- Status colours are fixed: green works, amber waits for you, blue is on a break. They and the labels stay equally readable at every time of day.
- Everything that shows a status uses the same status as the list on the right, and is in the legend.
- A change to the picture leaves hours, costs, how a status is decided and `office/*.py` alone.
- No extra lamps with shadows and no filter over the whole picture. Put light and shadow in the existing materials (`web/js/lightplan.js`).
- Share materials through `MatScope` in `web/js/kit.js`, so that a floor can still fade as one. Moving parts get `userData.dyn = true`, everything else is merged by `bakeStatic`.
- Work something out once or when it changes, not for every frame. Dispose of what you replace.
- With nobody at the controls the office draws at most 30 frames per second, and at full speed at once with a mouse, a key, a moving camera or the presentation.
- In the overview "waiting for you" is always written out in full. While walking you see only labels of your own floor.

## Measuring a change to the picture

- Use the same views before and after, with `?hour=8`, `?hour=13`, `?hour=18.5` and `?hour=21`: overview, first floor, a desk up close, walking on the third floor.
- Count draw calls and measure milliseconds per frame on a real graphics card, old and new in turns. No view may need more draw calls, and at most 5% more time. Otherwise the effect goes.
- Say what changed, what you measured and what you could not check. One commit per step.
