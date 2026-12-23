# Let your own AI agent install it

Copy the text below into Claude Code, Codex or another agent that can work on your computer.

```text
Install Agents Office on this computer: https://github.com/DJMarceles/agents-office

Goal: the office runs locally with my settings, and I know what it reads.

Steps
1. Check that Python 3.9 or newer is present and that this is macOS or Linux. If not, stop and tell me.
2. Clone the repository into my projects folder. Read README.md and SECURITY.md and tell me in five lines what it reads, keeps and sends.
3. Run `python3 server.py --demo --port 8799`, check that http://127.0.0.1:8799/api/health answers, and stop it again.
4. Ask me in one message for: company name, language (en or nl), brand colour, currency, VAT percentage, project folders and categories. Give a suggestion for each.
5. Save my answers with `python3 setup.py --yes company="..." language=...` (see `python3 setup.py --help`).
6. Start `./start.command`, check http://127.0.0.1:8765/api/health, and give me the link.
7. Compare one project with what I remember of yesterday: is the number of hours plausible? Show me the difference, do not smooth it over.

Do not
- send anything from my logs, settings or project names anywhere, and do not put them in your answer to others
- change host, turn on cloud, codex_cloud or claude_cli, or install a relay
- change files other than office.local.json
- commit or push anything

Done when: the office opens with my company name, and you have told me which numbers are measured and which are assumptions (docs/method.md).
```
