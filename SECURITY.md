# Security and privacy

Your agents' logs contain client names, code and sometimes keys. This page says what the office does with them.

## What it reads

| Source | What for |
|---|---|
| `~/.claude/projects`, `~/.codex/sessions` | which session does what, and when |
| running processes (`ps`, `lsof`) | is the session still alive |
| git in your project folders | branch, number of changed files, commit titles and counts |
| `~/.codex/.codex-global-state.json` | the names you gave projects in the Codex app; everything else in it is skipped |
| `bots.json`, `bots_dirs` (optional) | names of your own bots |

It only reads these. It never changes a log or a repository. Git can run programs that a project names in its own `.git/config`; the office switches that off, because it also looks at folders you have not opened yet. If a project brings its own filters, the office does not count its changed files.

## What it keeps

All in `data/`, on your computer, outside git:

- `scoreboard.json`: counts for 31 days
- `hours/`: working times per project, without an end date
- `hours/usage.db` and a daily copy: models and numbers of tokens per day and project, without an end date
- `hours/diary/`: the same as CSV files, with the names of your projects
- `hours/own-prices.json`: your own prices and what you pay per month
- `hours/projects.json`: names and kind of space you chose per project
- `hours/cloud-hours.json`: only with your own relay; times, project names and session numbers of cloud work
- `hours/leave.json`: which projects you marked as finished, links you added yourself and when each of your bots last reported
- `categories.json`: which project belongs to which category

These files hold times, counts, amounts you filled in and project folders. No prompts, answers or code.

## What it sends

Nothing by default. Four settings change that, and all four are off:

- `cloud`: fetches the list of cloud agents and their hours from the relay **you** host, and tells it which hours are stored here so it can delete them. There is no default address.
- `claude_cli`: runs `claude agents --json` on your computer.
- `codex_cloud`: runs `codex cloud list`, which contacts OpenAI with your own login.
- `iphone_widget`: writes one small file, `status-1.json`, to the folder of the Scriptable app in your own iCloud Drive, which Apple syncs to your devices. It holds numbers of agents, agent hours of the last seven days and the names of at most six projects that wait for you. Never files, commands, costs or other project names. If iCloud does not send that file for a quarter of an hour, the office goes on with `status-2.json` and so on. Switch the names off by tapping the widget; the office then also empties the older status files. The widget itself keeps the last 60 times it refreshed, per size, with the time of the status and a possible error message, on the iPhone and in the same iCloud folder (`refreshed-<size>.json`). No names. These files stay there until you delete them.

The hook in `cloud/` sends from a cloud environment to your relay: project name, session number and kind of work. The relay keeps the times worked until the office has fetched them, at most 90 days. See [docs/cloud.md](docs/cloud.md).

## What it opens

Only when you click, and only on a Mac except for web links:

- *Open* and *Come back* bring a window to the front, open the Codex app, or open a Terminal window that runs `claude --resume` in the folder of the project. For that last one the office writes a small file in your own temporary folder, which removes itself as soon as it runs. The browser only sends the number of a project; the office looks up the folder and session itself.
- If the old conversation is gone, a new one opens with a question ready for you. You decide whether to send it.
- Links you add yourself must be `https` and go to claude.ai, chatgpt.com, grok.com or meta.ai.

## The Mac app

`mac-app/install.sh` builds the app from `mac-app/main.swift` on your own Mac and downloads nothing. The app is a window on `http://127.0.0.1`: it opens other links in your normal browser and holds no keys. It starts the office from the folder you installed it from, and only stops a program if that turns out to be Agents Office. The office gets the permissions you give the app: macOS asks per folder, and separately before the app may bring a Terminal window to the front. The office only reads those folders. The app has no signature of a known developer, because it was built by you. Its log is `~/Library/Logs/Agents Office.log`.

## What protects you

- **Only this computer.** The server refuses to start on an address that others can reach.
- **Other websites cannot read along.** Every request must be addressed to `127.0.0.1` or `localhost`, which stops DNS rebinding. Changes are only accepted from the office's own page, one per connection.
- **Redaction.** `office/redact.py` masks keys, tokens and passwords, shortens paths and commands, and shows only the host of a web address before they reach the browser. It works with patterns, so it can miss an unusual key.
- **No outside code.** Three.js is included; the page may not load anything from another server.
- **Leak scan.** `tools/leakscan.py` looks for keys, e-mail addresses, home folders, unknown web addresses and your own list of words, before a commit and again on GitHub.

## What does not protect you

- Other users or programs on the same computer can open `http://127.0.0.1:8765` while the office runs. Do not use it on a shared machine.
- Privacy mode does not change the widget on your iPhone. Switch the names off there before you share that screen.
- Privacy mode hides names and commands. It does not hide how many agents and projects you have, or your company name.
- The hours overview shows the projects that you tick. Read the PDF before you send it. The CSV from the *Costs and profit* tab and the diary are internal: do not send those.
- The leak scan cannot recognise a client name that is not in your `.leakwords`.

## Report a problem

Use *Security > Report a vulnerability* in this repository. Do not put real logs or keys in a public issue. Reports are read, but there is no fixed response time, and only the newest version is ever fixed.
