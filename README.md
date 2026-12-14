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
docs/DEPLOY.md              first deploy, secrets, first sign-in, switching agents on
packages/backend            runner Lambda, API Lambda, DynamoDB store, claims check (tests: npm test)
packages/web                the GUI: Overview, Inbox, Threads, Subreddits, Agents, Runs, Spend, Settings, Instructions (React + Vite)
infra                       AWS CDK stack (DynamoDB, Lambdas, EventBridge Scheduler, HTTP API, Cognito, S3 + CloudFront)
cli/publish-draft.mjs       send a locally written draft to the cloud Inbox
cli/add-thread.mjs          hand a Reddit thread (link + pasted text) to the cloud Threads list
```

### Run an agent locally (Claude Code)

From this folder, in Claude Code:

```
/run-agent video-script            # one batch of new video scripts
/run-agent video-script feature=route-weather platform=tiktok
```

The skill reads the agent's prompt plus `brand/`, `product-facts.md` and `performance.md`, and writes drafts to
`queue/`. Local runs use your Claude subscription, not API tokens.

### Run in the cloud

Built, not yet deployed. After the first deploy (`docs/DEPLOY.md`) every agent is **off**; you switch it on in the GUI,
which turns its EventBridge schedule on. The runner calls the Claude API, saves drafts to the Inbox and checks each one
against `brand/claims.md`. A global kill switch, a monthly cap and a per-agent budget stop spending.

```
npm install
npm test            # backend tests, no AWS or API key needed
npm run typecheck
npm run synth       # builds the GUI and synthesizes the stack, no AWS account needed
```

**Reddit replies** (`reddit-reply`): paste a thread's link and text on the GUI's **Threads** page (or `cli/add-thread.mjs`),
press **Draft replies now**, and a disclosed, link-free-unless-allowed reply lands in the Inbox for you to edit and post from
your own account (**Open thread and copy reply** does both in one click). The system never reads Reddit and has no Reddit
credentials. Only subreddits on the GUI's **Subreddits** page (with the day you read their rules) are drafted for; see
`docs/DEPLOY.md`. The GUI is served at https://weatherpointagents.trieasapps.com once deployed.

To send a draft you wrote locally to the same Inbox: `node cli/publish-draft.mjs queue/<file>.md`
(needs `MARKETING_API_URL` and `MARKETING_INGEST_KEY`, see `docs/DEPLOY.md`).

## Status

| Phase | What | State |
| --- | --- | --- |
| 0 | Repo, brand, product facts, local video-script agent, launch script bank | **built 2026-12-14** |
| 1 | AWS runner (Lambda + EventBridge), API, DynamoDB, GUI (Inbox, Agents, Runs, Spend), weather-moment agent | **built 2026-12-14, not deployed**, see `docs/DEPLOY.md` |
| 2a | `reddit-reply` agent: paste-in threads, disclosed reply drafts, per-subreddit rules, Threads page | **built 2026-12-14, not deployed, not run against the real API** |
| 2b | Analytics and App Store review-reply agents | planned, after launch |

## Keeping product facts true

`product-facts.md` is derived from the app repo's docs and must be refreshed at every release. It has a
"not shipped / unconfirmed" section on purpose: agents must not promise anything listed there.
