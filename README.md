# Agents Office

**See what your AI agents are really doing, how many hours and tokens they put into each project, and whether your rate covers that.**

[Website](https://agents-office.marcelesai.com) · [Try the demo in your browser](https://agents-office.marcelesai.com/demo/index.html) · [Nederlands](https://agents-office.marcelesai.com/nl/)

Agents Office reads the log files that Claude Code and Codex already keep on your computer and turns them into a small 3D office. Every agent sits in the room of its project. From the same logs it makes an hours overview per client, shows what the tokens cost, and gives a time-savings estimate that shows its own assumptions.

![The office with invented sample projects](docs/images/office.jpg)

![Claude in orange waiting for you, Codex in blue at work, and a bot on a break in the yoga space](docs/images/agents.jpg)

Everything runs on your own computer. No account, no cloud, no packages to install.

## Try it in one minute

You need Python 3.9 or newer and a recent browser, on macOS or Linux.

```bash
git clone https://github.com/DJMarceles/agents-office.git
cd agents-office
python3 server.py --demo
```

Open http://127.0.0.1:8765. All projects you see are invented; your own logs are not read. Stop with Ctrl+C.

## Use it with your own agents

```bash
./start.command
```

On a Mac you can also double-click `start.command`. The first time it asks for your company name, language, colour, currency and project folders. The answers go into `office.local.json`, which stays out of git. Change them later with `python3 setup.py`. The first start reads all your logs; with thousands of sessions that takes a minute or two.

Would you rather have your AI agent do this? Give it the text in [docs/install-with-an-agent.md](docs/install-with-an-agent.md).

## What you get

| | |
|---|---|
| **Live overview** | Who is working, who is waiting for you and who is idle, per project. Click an agent for the evidence: log file, process, last steps. |
| **A room for every project** | The building grows with your work: extra floors appear by themselves, up to 40 projects. Music and podcast projects sit in their own studio. |
| **Your own names** | Give a project the name you use. It shows everywhere, and the hours stay with the folder. Names from the Codex app appear by themselves. |
| **On leave** | Projects that have been quiet for a day or more, in one list. Pick up the conversation where it stopped, or tick a project off. |
| **Hours per client** | Tick projects, pick a period, fill in a rate. Save as PDF or CSV. |
| **Costs and profit** | Tokens per model, what they are worth at the official price of that day, and the lowest rate per agent hour that still leaves your margin. For your eyes only: amounts never end up in the client document. |
| **Cloud hours** | With your own relay, work by Claude Code in the cloud gets a line of its own next to the measured hours. Never added up silently. |
| **Diary** | Every day the office writes hours, models and tokens per project to a CSV file, so you can always look back. |
| **Time savings** | How long the same work would take by hand, compared with the time you spent yourself. Measured and assumed numbers are kept apart. |
| **Mac app** | The office in your Dock, in a window of its own. You build it on your own Mac with one command. |
| **iPhone widget** | One glance on your home screen: do I have to act, or can it wait? Off by default. |
| **Replay** | Play back recent sessions, one at a time or all at once. |
| **Privacy mode** | Hides project names, files, branches and commands, for a video or a screen share. |

![Hours overview for a client](docs/images/hours.jpg)

![Costs and profit, with invented amounts](docs/images/costs.jpg)

![Company overview with time savings](docs/images/scoreboard.jpg)

The thinking behind it, with what every number does and does not prove, is in **[docs/method.md](docs/method.md)**. Read it before you show a number to a client.

## On leave and on holiday

![The departure board in the reception: 6 projects on leave, 3 on holiday](docs/images/departures.jpg)

Work that goes quiet is easy to forget. A project you worked on today stays in the office. After a day of silence it goes on **leave**, after seven days on **holiday**. The departure board in the reception shows how many there are. Click it, or *On leave* in the menu on the left, for the list.

- **Come back** reopens the last conversation: Claude Code in a new Terminal window, Codex in its own app, cloud work in your browser. If the conversation no longer exists, you get a new one in the same folder with a question ready to paste. Nothing is sent by itself. For Claude Code and Codex this only works on a Mac.
- **Finished** takes a project off the list. If work comes in after that, it returns by itself. Nothing is deleted.
- **Add your own** is for a conversation the office cannot see, such as a project in the Claude or ChatGPT app. Give it a name and paste the link. Links to claude.ai, chatgpt.com, grok.com and meta.ai are accepted.
- **Search** above the list of agents finds these projects too, in a block of their own below the active ones.
- The list also says how many files in a project have not been committed yet, or that this is unknown.

![The list of projects on leave, with invented projects](docs/images/leave.jpg)

## As a Mac app

<img src="mac-app/icon-1024.png" width="96" alt="The icon of the Mac app">

```bash
xcode-select --install      # once, only if you do not have Apple's command line tools yet
mac-app/install.sh
```

This builds **Agents Office** on your own Mac and puts it in Applications. You need macOS 14 or newer. There is no ready-made download: Apple asks for a paid developer account for that, and this way you can read what you install. To keep the app in your Dock, right-click its icon while it is open and choose *Options > Keep in Dock*.

- The app starts the office from this folder by itself. You no longer need `start.command` or a Terminal window.
- Close the window and the office keeps running, so measuring and the iPhone widget go on. With Cmd+Q the app first asks whether you want to stop the whole office.
- After a `git pull` the app restarts the office with the new version within about a minute. You do not have to install the app again. Did you move this folder? Then you do.
- Rates and costs that you filled in on the hours page in your browser are not in the app yet, because every browser keeps its own. Fill them in once more.

**macOS will ask for permission.** If you have projects in Documents, Desktop, Downloads or iCloud Drive, macOS asks whether Agents Office may open that folder. Until you click *Allow*, the office shows everything else and tells you at the top which folder it is waiting for. The question can be behind another window. Is this folder itself in such a place? Then the office cannot open until you answer, and the app says so. You can change your answer in *System Settings > Privacy & Security > Files and Folders*.

Remove it: quit the app and drag it from Applications to the bin. Your hours and settings are in this folder and stay there.

## On your iPhone

![The widget on an iPhone, with invented projects](docs/images/iphone-widget.jpg)

The widget answers one question: do I have to act, or can it wait? You need a Mac with iCloud Drive and the free app [Scriptable](https://apps.apple.com/app/id1405459188).

1. Install Scriptable on your iPhone and open it once. Your iPhone and Mac use the same Apple account, with iCloud Drive on.
2. Run `python3 setup.py` on your Mac, answer *yes* to the widget question and start the office again. It puts the script and the pictures in the Scriptable folder.
3. Add a Scriptable widget to your home screen, hold it, choose *Edit Widget* and pick the script *Agents Office*. Small, medium, large and lock screen all work.

Good to know:

- iOS decides when a widget refreshes, usually every 20 to 60 minutes; the widget asks for a turn every 20 minutes, and every hour between midnight and 6. Open the script in Scriptable to see when each size refreshed last. The widget always shows how old its status is, and gives no verdict when the Mac has been quiet for half an hour.
- It shows numbers, agent hours of today and the names of projects that **wait for you**. Tap the widget to switch those names off; then they do not leave your Mac any more. The lock screen never shows names.
- An agent that is done keeps waiting on the widget until you respond, for at most three hours.
- Stop using it: set `iphone_widget` to `false`, then delete the script and the folder *Agents Office* in Scriptable.

If nothing arrives, look at `widget` in http://127.0.0.1:8765/api/health. `ok` means that the Mac writes the file; `waiting for Scriptable` means that its iCloud folder is not on your Mac yet; `iCloud is stuck` means that iCloud does not send the file, and the office then goes on by itself under another file name; `PermissionError` means that macOS wants you to give Terminal access to your files.

## What is proven and what is not

This is version 0.14.1; what changed is in [CHANGELOG.md](CHANGELOG.md). The automated tests and the sample data work on macOS and Linux. Live status, hours and tokens have also been tried with a month of real logs, on one Mac. That is one person's way of working, so these parts are still **experimental**:

- live status (working, waiting, idle)
- hours and time savings
- tokens, costs and profit

The iPhone widget was made in the author's own office first and used there on one iPhone. The version here, with new pictures and translations, has only been tried in a simulated widget screen.

The leave list and the Mac app also come from the author's own office. The Mac app here was built and tried on one Mac, an Apple silicon model with macOS 26: opening, closing the window, quitting, restarting after an update, a server that keeps waiting, and a port that is taken. That was with test logs.

These have not been tried with real work at all:

- the buttons that open a window or session (macOS only)
- the real permission windows of macOS with this app, and an Intel Mac or macOS 14 and 15
- cloud agents, cloud hours and bots
- a building with dozens of projects: it has been tested with sample projects, but not how smoothly it runs on an older computer

Check a day you remember well before you rely on the hours, and compare the tokens with the usage page of your provider. The log formats of Claude Code and Codex are not a fixed standard; an update of those tools can break something here.

Windows is not supported yet.

## Privacy and safety

- The office only listens on your own computer and refuses to start on a network address. Other websites cannot read it either.
- It never shows prompts, answers or tool output. Commands are shortened, and everything that looks like a key is masked.
- By default nothing is sent anywhere. Cloud agents are off until you host your own relay: [docs/cloud.md](docs/cloud.md). The iPhone widget is off until you switch it on, and then goes through your own iCloud Drive.
- The only official copy is `github.com/DJMarceles/agents-office`. Somebody else's copy may have been changed.

What it reads, keeps and sends is listed in [SECURITY.md](SECURITY.md).

## Settings

`python3 setup.py` covers the common ones. Everything else goes by hand into `office.local.json`; the names and defaults are in [`office/config.py`](office/config.py).

| Setting | What it does |
|---|---|
| `company`, `accent`, `logo_file` | your name, colour and logo on the building and the hours overview |
| `language` | `en` or `nl`; a new language is one file in `web/locales/` |
| `timezone`, `currency`, `vat_percent` | for times and amounts; exchange rates are built in for EUR and USD, for other currencies you fill in the rate yourself |
| `project_dirs` | folders with your git projects |
| `categories` | groups by words in the project name, such as `{"Clients": ["acme"]}` |
| `studio_words` | projects with these words in the name go to the music studio; you can also choose the space per project |
| `max_projects` | most rooms the building draws at once; default 40 |
| `port` | default 8765 |
| `claude_cli`, `codex_cloud` | also ask the Claude or Codex command line tool for status; off by default |
| `cloud` | show agents and hours from your own relay; off by default |
| `iphone_widget` | keep the iPhone widget up to date through your own iCloud Drive; off by default |

**Back up `data/hours/`.** Claude Code deletes its logs after 30 days by default. After that, this folder is the only place where those hours, tokens and project names still exist. Start the office at least once every four weeks, otherwise there will be gaps.

Breaks are decoration. The garden has a gym and a yoga space, the roof has a terrace; agents without work go there. The office says so, and the state itself (working, waiting, idle) is measured.

**Name a project** in its room (click the room) or in the company overview under *Per project*. Claude does not keep a changed project name on your computer, so that one you type here yourself. Leave the name empty to go back to the automatic one.

**Update to a newer version** with `git pull`, and start the office again. Your settings and `data/` stay as they are.

## Tokens, prices and the diary

- Open the hours overview and choose **Costs and profit**. Fill in your rate, the margin you want and what you really pay per month.
- The price list is in [`office/prices.py`](office/prices.py) and was checked on 23 December 2026. Prices change. What you fill in on the page goes first, has a start date and survives an update. A price that is not known shows as *unknown*, never as zero.
- The diary is in `data/hours/diary/`: `diary-2026-12.csv` per day and project, `models-2026-12.csv` per model as well. These are copies to read; if you edit one, the office writes over it. The source is `data/hours/usage.db`.

## Take it and make it yours

This is a tool I use myself, shared as it is. Copy it, change it, use it for your clients. There is no support, no warranty and no promise of updates, and questions, issues and pull requests are not handled here. You run it at your own risk: check the numbers yourself before you invoice or decide anything with them.

Found a security problem? Then I do want to know, privately: see [SECURITY.md](SECURITY.md#report-a-problem).

If you change the code:

```bash
git config core.hooksPath .githooks     # scan for private data before every commit
python3 -m pip install pytest           # Node.js 22.18 or newer is needed for some tests
python3 -m pytest -q
```

Put the names of your clients and projects in `.leakwords`, one per line, before your first commit. The scan then stops them too. That file itself stays out of git.

## License

[MIT](LICENSE). Three.js is included under its own [MIT license](web/vendor/LICENSE-three.txt). Claude, Codex and the other product names belong to their owners; this project is not affiliated with them.

Created by Marcèles AI.
