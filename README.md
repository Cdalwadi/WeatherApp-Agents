# WeatherPoint Marketing

Agents that research and draft marketing content for **WeatherPoint**, an iOS weather app published by
TRIEAS APPS & MEDIA LLC, for Reddit, TikTok and Instagram.

**The rule that never changes: agents draft, a person posts.** No agent holds social-media credentials or posts
anything. Every output lands in `queue/` as a draft for review.

## How it works

```
agents/<name>/agent.md      the prompt (source of truth, versioned in git)
agents/<name>/config.json   schedule, model, budget, inputs
brand/                      voice, approved and forbidden claims, platform playbooks
product-facts.md            what the app is, does and does not do (agents read this, not the app repo)
queue/                      drafts waiting for review (one file per draft)
performance.md              what was posted and how it did (feeds the analytics agent)
docs/PLAN.md                the full plan and tech solution (cloud runner, GUI, cost)
```

### Run an agent locally (Claude Code)

From this folder, in Claude Code:

```
/run-agent video-script            # one batch of new video scripts
/run-agent video-script feature=route-weather platform=tiktok
```

The skill reads the agent's prompt plus `brand/`, `product-facts.md` and `performance.md`, and writes drafts to
`queue/`. Local runs use your Claude subscription, not API tokens.

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Repo, brand, product facts, local video-script agent, launch script bank | **built 2026-12-14** |
| 1 | AWS runner (Lambda + EventBridge), API, DynamoDB, GUI (Inbox, Agents, Runs, Spend) | planned, see `docs/PLAN.md` |
| 2 | Reddit listening, analytics and App Store review-reply agents | planned, after launch |

## Keeping product facts true

`product-facts.md` is derived from the app repo's docs and must be refreshed at every release. It has a
"not shipped / unconfirmed" section on purpose: agents must not promise anything listed there.
