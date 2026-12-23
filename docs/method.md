# The method: overview, hours, costs, savings, decision

If you run several AI agents at the same time, you lose sight of four things: who is doing what, how much time goes where, what it costs, and whether it pays off. This method answers them in that order. Each step uses the one before it, so do not start with the savings.

## 1. Overview: what is happening now?

One room per project, one figure per agent. Three states:

| State | Evidence |
|---|---|
| Working | the turn or tool call is still open in the log and the process is alive |
| Waiting for you | the turn is finished or a question is open, for less than 15 minutes |
| On a break | everything else |

*That* an agent is on a break is measured. *What* it does there (table tennis, coffee) is decoration.

**What to do with it.** "Waiting for you" is your bottleneck. If agents wait all day, a sixth agent will not help; faster decisions or clearer assignments will.

**Blind spot.** In the log, a running tool looks the same as a tool that waits for your permission. Both show as working.

## 2. Hours: where does the time go?

The hours overview is meant for a client, so it counts strictly, per minute, from the times in the log:

- Silences longer than 5 minutes do not count, or 30 minutes if a tool was still running.
- Waiting for you does not count.
- Agents that work at the same time add up. Three agents for one hour is three agent hours. The elapsed time is shown separately.
- A resumed or copied session counts once.
- Your own guidance is off by default. A minute in which you worked on several projects is divided over them.
- Cloud work does not count, because its times cannot be checked here. With your own relay you can show it on a line of its own, marked as reported and not measured.

The scoreboard counts in blocks of 5 minutes and comes out higher. Use it for your own trend, never for an invoice.

**What to do with it.** Agree with your client beforehand what an agent hour is. It is machine time, not your time. If you charge for it without explaining that, you will get a question you cannot answer.

## 3. Costs: is your rate high enough?

An agent hour is not free, and the costs per hour differ a lot per model and per project. The office puts two amounts side by side:

| Number | Kind | How |
|---|---|---|
| Tokens per model | measured | from the logs; an answer that is in two logs counts once |
| API value | calculated | tokens × the official price on that day, converted with the average exchange rate of that month |
| Actually paid | you fill it in | your subscriptions and API costs per month, divided over **all** your projects by API value; usage that is not ticked or has no hours is shown below the total, so the table adds up to what you paid |
| Agent hours per model | estimate | the hours of a day, divided by the number of answers per model |
| Minimum rate | calculated | API value per agent hour ÷ (1 − the margin you want). Hours without recorded tokens or without a known price are left out, so they do not make the rate look lower than it is |
| Profit | calculated | revenue − actually paid − the cost price of your guidance, if you fill that in |

**Why the minimum rate is based on API value and not on your subscription.** A subscription can be far cheaper than the API. That is your advantage, not a fixed fact: limits and prices change, and with more work you may need the API after all. A rate that only works with today's subscription is a rate that you cannot keep.

**What is not in it.** Your own time (unless you fill it in), tax, fixed costs, cloud agents and separate bots. A rate above the minimum covers the tokens; that does not make it a good price.

**With the client.** Models and numbers of tokens can be shown in the client document. Amounts, margin and profit cannot. That is deliberate: agree on a price for the result or the hour, not on your purchasing costs.

**Unknown is never zero.** If a price is missing, the office says so and calls the total incomplete.

## 4. Savings: what would it have cost by hand?

Here the measuring stops and the assumptions start. The office keeps them apart:

| Number | Kind | How |
|---|---|---|
| Agent hours | measured | from the logs |
| My time: steering | measured | every 10-minute block in which you typed or dictated something |
| My time: reviewing in the chat | measured | from the agent's answer to your next message, if that came within 15 minutes |
| My time: reviewing elsewhere | **assumption** | testing an app or reading code is invisible here; you choose 0, 30, 60 or 120 minutes per working day |
| Hours by hand per agent hour | **assumption** | you choose 2, 3, 5 or 8 |
| By hand | estimate | agent hours × that factor |
| As productive | estimate | by hand ÷ my time |
| As fast | estimate | by hand ÷ the hours in which you or at least one agent was working |
| Less of your own time | estimate | 1 − my time ÷ by hand |
| Full-timers | estimate | by hand ÷ 40 hours a week |

### Where the factor comes from

- **2** is the default and the cautious choice.
- **3** is our own calculation from [METR's data on real work](https://metr.org/notes/2026-02-17-exploratory-transcript-analysis-for-estimating-time-savings-from-coding-agents/): per person, the time gain (2.1 to 11.6 times) divided by the average number of agents at once (1.07 to 2.74). That gives 2.0 to 4.2. METR does not publish this number itself, calls its time gain a soft upper bound, and looked at seven of its own people.
- **8** follows from a [trial by Carnegie Mellon and Stanford](https://arxiv.org/abs/2510.22780): agents needed 88.3% less time, counted only over tasks that both human and agent finished well. Agents succeeded less often than people.
- **5** lies between the two studies. There is no source for that exact number.

### Find your own factor

Your work is not theirs. Take five finished tasks. Before you look at the logs, write down how long each would have taken you by hand. Divide that by the agent hours of the task. Use the middle one of the five, and repeat it every quarter. That is still an estimate, but it is yours.

### What this does not prove

- An agent hour that produced nothing usable counts just as much as one that did. Hours are effort, not value.
- Work you would never have done by hand is not a saving. It may be a gain, but a different one.
- Reviewing elsewhere starts at 0. If you test a lot outside the chat, the savings look too good until you fill that in.

## 5. Decision: what do you change?

Once a week, ten minutes:

1. **Waiting.** Which project waited for you most? Give that agent more room to decide, or a sharper assignment.
2. **Hours against value.** Which project took many agent hours and delivered little? Stop it, split it or rewrite the assignment.
3. **Your own time.** Is your steering time per agent hour going down? If not, you are adding agents and not leverage.
4. **Price.** Is your rate still above the minimum, and does it match what the client gets?

## How to talk about the numbers

Good: "Agents worked 37 hours on this project, measured from the logs. By our cautious estimate that replaces about 74 hours by hand."

Not good: "AI made us 5.5 times as productive." That leaves out that the factor was chosen, not measured.
