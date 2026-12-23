# Changelog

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
