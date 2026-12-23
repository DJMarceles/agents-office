# Cloud agents (experimental, off by default)

An agent in the cloud cannot reach your computer. It can report to a small relay that **you** host, and the office fetches the list from there. There is no shared relay and no default address: without your own, the installer stops.

Only do this if you really need it. Without it the office works fine and nothing leaves your computer.

## What is sent

Project name, session number, kind of work (reading, editing, testing, running) and the time. No prompts, code, output, file names or commands. The relay keeps the last status per agent, in memory, for at most 24 hours.

If even the project name is too much, set `OFFICE_PROJECT` to another name in the cloud environment.

## 1. Make two keys

```bash
openssl rand -hex 32    # REPORT_TOKEN: may only report
openssl rand -hex 32    # READ_TOKEN: may only read; this one stays with you
```

## 2. Host the relay

`cloud/relay.ts` is one file that runs on [Bun](https://bun.sh). Any host that can run it behind https will do. Give it `REPORT_TOKEN` and `READ_TOKEN` as secrets; it listens on `PORT`, or 3000. Check it: `https://your-relay.example/health` answers `{"ok":true}`.

Run one copy only. Every copy has its own memory.

## 3. Connect the office

Make `data/cloud.json`. It stays out of git:

```json
{ "url": "https://your-relay.example", "token": "your READ_TOKEN" }
```

Set `"cloud": true` in `office.local.json` and restart.

## 4. Connect a Claude Code cloud environment

1. Allow the address of your relay in the network settings of the environment.
2. Set `OFFICE_URL` to the https address of the relay and `OFFICE_TOKEN` to your `REPORT_TOKEN`. If your environment can add the key to outgoing requests by itself, use that and leave `OFFICE_TOKEN` out.
3. Use the text of `cloud/install.sh` as the setup script.

An agent in that environment can read `OFFICE_TOKEN`. That is why this key can only report and never read.

## Bots that report themselves

Muse, Dots and Grok Bot can report through their own connector, if they allow one. In the office, open the list with agents and choose *Connect Muse, Dots and Grok Bot* at the bottom. Each bot gets its own secret link that can only report the status of that bot. The office cannot check whether the bot tells the truth.

## Turn it off

Set `"cloud": false`. To cancel all keys and links, give the relay new tokens.
