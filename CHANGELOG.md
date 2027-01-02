# Changelog

## Unreleased

**New**

- A search field above the list of agents and projects, also in the separate window. It searches by project name, Claude, Codex or cloud. Projects on leave and on holiday show in a block of their own below the active ones; a click opens the project under On leave. Their list is only fetched once you search. Turning on privacy mode empties the field.
- After sunset the light in a room says what happens there: warm where an agent works, amber around an agent that waits for you, dim when nobody works. It uses the same status as the list on the right and is in the legend.
- Morning, day, evening and night each have a light of their own. Outside gets darker at night, and glass no longer reflects a daylight sky in the evening.
- Furniture and walls stand on the floor: a soft contact shadow, worked out once when a floor is built. It costs no extra draw calls.
- Wood, carpet, stone, metal and glass differ in gloss and relief. Glass mirrors a little more when you look along it.

**Changed**

- The overview is calmer. An agent that waits for you is always written out in full, a room shows its name and how many agents work there. Everything else appears when you point at a room, an agent, a row of the list or a floor button, when you select something or when you zoom in.
- The office draws at most 30 frames per second while nobody operates the picture. A mouse, a key, a moving camera or the presentation brings full speed back at once.
- Everything of a floor that stands still and has a plain colour is now drawn together. The overview needs about half as many draw calls and looks the same.
- Glows that are off are no longer drawn, and lamps, ceilings and screens with the same look share their material.

**Fixed**

- When the port is already in use, the office now stops before it counts or writes anything. Before, the sample mode sometimes left a folder behind.
- "Walk inside" shows only the labels of the floor you are on. Before, labels of agents on other floors floated through the ceiling and the floor.

## 0.14.1

**Fixed**

- One log with an unexpected line no longer leaves the whole office, the replay or the scoreboard empty. That one log is skipped and the window of the office says so.
- Folders in `ignore_dirs` now also stay out of the replay, the rooms and the commits on the scoreboard. Before, only their agents were left out.
- `start.command` uses the `port` from your settings, as the Mac app already did.
- The office answers during the count on a computer where macOS still waits for your permission to open a folder.
- `cloud/install.sh` leaves a `~/.claude/settings.json` that it cannot read alone, instead of starting a new one.
- `mac-app/install.sh` with a folder such as `Apps` puts the app there from where you are, not inside `mac-app/`.
- In privacy mode, cloud projects on leave no longer say that they cannot come back.
- The iPhone widget no longer stops for good when iCloud hangs on a file. The office now updates its status file in place, checks whether iCloud sends it, and goes on under another name after a quarter of an hour. While that does not work, the header of the office and `/api/health` say so.
- While macOS waits for your permission, or a network drive does not answer, hours are no longer booked under a temporary copy (a git worktree) of the project. The office waits for the answer. After this update it reads the logs that are still there once more, which corrects hours that were booked that way.
- The same goes for a network drive that gives an error instead of no answer. A project on it is not reported as gone, and its hours wait until the drive is back.
- A network drive that is gone no longer stops the office, and a slow git project no longer looks like a question from macOS.
- Projects stay in view when their folder cannot be read for a moment.
- Your own project names stay when their file cannot be read for a moment, and a name that could not be saved is not shown as if it was.
- `mac-app/install.sh` only removes the app you have once the new one is in its place, says so when signing fails, and recognises an open app in a folder such as `Apps (test)`.
- A `.git` file of a worktree that may not be read for a moment no longer puts hours under that worktree.
- An update of the iPhone widget keeps the colour and icon you chose in Scriptable, and `/api/health` no longer shows a fault that is over.
- The hours document no longer says "0 days with work" next to hours that the cloud reported.
- A git repository in your home folder, for your settings, no longer gives its name to cloud work in other folders. For this, run `cloud/install.sh` again in your cloud environment.
- The key of your own relay is only sent over https or to this computer itself, and never along to another address.

**Update**: `git pull`, start the office again and reload the page. The Mac app does not need to be built again.

## 0.14.0

**New**

- **On leave and on holiday.** Projects that have been quiet for a day or more are on a departure board in the reception and in a list. *Come back* reopens the conversation, *Finished* takes a project off the list, and you can add your own project with a link. See [On leave and on holiday](README.md#on-leave-and-on-holiday).
- **A Mac app.** The office in your Dock, with its own icon and window. You build it on your own Mac with `mac-app/install.sh`. See [As a Mac app](README.md#as-a-mac-app).

**Changed**

- The office no longer stands still while macOS waits for your permission to open Documents, Desktop, Downloads or iCloud Drive. It shows what it knows and says at the top which folder it is waiting for.
- Resuming a Claude session opens a Terminal window without asking for the *Automation* permission first.
- A session that you only opened, without doing anything in it, no longer counts as work.

**Update**: `git pull`, start the office again and reload the page. Your settings and `data/` stay as they are.

## 0.13.1

**Changed**

- The iPhone widget fetches its status in a sturdier way. Every size reads it straight from iCloud and uses the newest it can find, gives up waiting after 6 seconds, and still shows the new status when a picture fails.
- It asks for a refresh every 20 minutes, and every hour at night. The menu in Scriptable shows when each size refreshed last.

**Update**: `git pull` and start the office again. With the widget on, the office puts the new script in iCloud by itself.

## 0.13.0

**New**

- A widget for your iPhone: do I have to act, or can it wait? Small, medium, large and for the lock screen, through the free Scriptable app and your own iCloud Drive. Off by default; `python3 setup.py` asks for it. See [On your iPhone](README.md#on-your-iphone).

**Changed**

- The top bar no longer overlaps in a narrow window. Counters that do not fit disappear, the most important ones stay longest.
- Codex has its own blue in the replay counters too.

**Update**: `git pull`, start the office again and reload the page. Your settings and `data/` stay as they are.

## 0.12.0

**New look**

- The agents are androids now: Claude white with orange, Codex steel with cobalt, bots in a colour and head shape of their own. Status shows as light in face, chest and back: green works, amber waits for you, blue is on a break.
- All poses and movements are new, with real elbows and knees.
- The scoreboard is 42 metres wide. Left what happens now, middle what got done, right the comparison and the categories in turn. One block per agent at the bottom, so you can count from far away.
- Trees, hedges and plants with real leaves, new floors, furniture, light and clouds, and electric cars of our own design.
- Everything is still drawn in code. There are no model or image files to download.

**Changed**

- Less work per frame: a figure is one draw call instead of dozens, with a simpler version far away, and the page size is measured once per frame.
- Project labels no longer cover the numbers on the scoreboard.
- Files are served with a fixed list of content types.

**Update**: `git pull`, start the office again and reload the page. Your settings and `data/` stay as they are.

## 0.11.0

**New**

- The building grows with your work: every project that is busy gets a room, with extra floors when needed, up to 40 projects (`max_projects`).
- A music studio for music and podcast projects. The words that send a project there are yours to choose (`studio_words`), and you can set the space per project.
- Your own project names. Type one in a room or in the company overview; names from the Codex app appear by themselves. Hours stay with the folder.
- A gym and a yoga space in the garden for agents without work. This is decoration, as the office says.
- Cloud hours: with your own relay, cloud work appears on a line of its own, reported and not measured. Off in the client document by default.

**Changed**

- If you use a relay: replace `cloud/relay.ts` and `cloud/install.sh` to get cloud hours. The relay now keeps times until your office has fetched them, at most 90 days.
- An agent in the cloud that waits for other agents no longer counts as running a command.
- A few Dutch texts that were still in English.

**Update**: `git pull` and start the office again. Your settings and `data/` stay as they are.

## 0.10.0

First public version: live overview, hours per client, costs and profit, diary, time savings, replay and privacy mode.
