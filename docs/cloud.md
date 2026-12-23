# Cloud agents (experimental, off by default)

An agent in the cloud cannot reach your computer. It can report to a small relay that **you** host, and the office fetches the list from there. There is no shared relay and no default address: without your own, the installer stops.

Only do this if you really need it. Without it the office works fine and nothing leaves your computer.

## What is sent

Project name, session number, kind of work (reading, editing, testing, running) and the time. No prompts, code, output, file names or commands. The relay keeps:

- the last status per agent, in memory, for at most 24 hours
- the times in which cloud sessions worked (start, end, project name, session number), until your office has fetched them, for at most 90 days

If even the project name is too much, set `OFFICE_PROJECT` to another name in the cloud environment.

## 1. Make two keys

```bash
openssl rand -hex 32    # REPORT_TOKEN: may only report
openssl rand -hex 32    # READ_TOKEN: reads, and clears hours that are fetched; stays with you
```

## 2. Host the relay

`cloud/relay.ts` is one file that runs on [Bun](https://bun.sh). Any host that can run it behind https will do. Give it `REPORT_TOKEN` and `READ_TOKEN` as secrets; it listens on `PORT`, or 3000. Check it: `https://your-relay.example/health` answers `{"ok":true}`.

Run one copy only. Every copy has its own memory.

To keep hours through a restart, attach a volume and set `HOURS_DIR` to its folder (on Railway a volume is found by itself). Without a volume it works too, but a restart loses the hours that were not fetched yet. The office warns you about that.

## 3. Connect the office

Make `data/cloud.json`. It stays out of git:

```json
{ "url": "https://your-relay.example", "token": "your READ_TOKEN" }
```

Set `"cloud": true` in `office.local.json` and restart.

## 4. Cloud hours

Once the relay runs, the office fetches the hours every minute and stores them in `data/hours/cloud-hours.json`. In the hours overview they appear under *Cloud work*:

- They are **reported, not measured**. They have their own line and total, and are off in the client document until you tick them.
- A cloud session with the same project name as a folder on your computer is linked by itself. The rest you link once.
- Silences longer than 5 minutes do not count, or 30 minutes while a command runs. An agent that waits for other agents does not count.
- Only work from the moment you connected. Bots that report themselves have no hours, and there are no tokens or costs of cloud work.

**Coming from version 0.10?** Replace the file on your relay by the new `cloud/relay.ts` and use the new text of `cloud/install.sh` in your cloud environment. With the old relay everything else keeps working.

## 5. Connect a Claude Code cloud environment

1. Allow the address of your relay in the network settings of the environment.
2. Set `OFFICE_URL` to the https address of the relay and `OFFICE_TOKEN` to your `REPORT_TOKEN`. If your environment can add the key to outgoing requests by itself, use that and leave `OFFICE_TOKEN` out.
3. Use the text of `cloud/install.sh` as the setup script.

An agent in that environment can read `OFFICE_TOKEN`. That is why this key can only report and never read.

## Bots that report themselves

Muse, Dots and Grok Bot can report through their own connector, if they allow one. In the office, open the list with agents and choose *Connect Muse, Dots and Grok Bot* at the bottom. Each bot gets its own secret link that can only report the status of that bot. The office cannot check whether the bot tells the truth.

## Turn it off

Set `"cloud": false`. To cancel all keys and links, give the relay new tokens.
