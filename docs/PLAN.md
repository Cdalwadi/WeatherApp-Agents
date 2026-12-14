# Plan and tech solution (approved 2026-12-14)

Goal: agents that draft marketing for WeatherPoint on Reddit, TikTok and Instagram, run in the cloud cheaply, run locally in
Claude Code, and are managed from a small web GUI. Agents draft; a person posts.

## Architecture (Phase 1)

```
EventBridge Scheduler --> runner Lambda (one, generic) --> Claude API --> DynamoDB (drafts, runs, agent config)
                                                                 ^
GUI (React + Vite on S3/CloudFront) --> HTTP API Gateway --> API Lambda (Cognito JWT) --+
Claude Code (local)  /run-agent  --> CLI publish-draft --> same API (API key in SSM)
```

- **Agents**: `agents/<name>/agent.md` (prompt) and `config.json` (schedule, model, budget, inputs). Git is the source of truth
  for prompts. The GUI edits operational settings plus an "extra instructions" field, not full prompts.
- **Runner**: loads the agent files bundled at deploy, calls the Claude API in a simple tool loop. Haiku filters, Sonnet drafts,
  prompt caching for the brand and facts text, Batch API for non-urgent runs. A guardrail pass checks drafts against
  `brand/claims.md` and `product-facts.md`.
- **On/off**: the GUI toggles the EventBridge schedule via API; the runner also checks an `enabled` flag and the month's spend in
  DynamoDB before any model call. A global kill switch and a monthly cap (default $10) in the GUI; AWS Budgets alarm as a backstop.
- **GUI pages**: Inbox (edit, approve, reject, copy, mark posted with URL), Agents (toggle, schedule, model, budget, run now,
  status), Runs (logs, tokens, cost), Spend (month to date vs cap, kill switch).
- **Auth**: Cognito user pool with one user and MFA, self-signup off, HTTP API JWT authorizer.
- **Secrets**: SSM Parameter Store SecureString (free), not Secrets Manager.
- **IaC / deploy**: AWS CDK in TypeScript (same as the app's backend), GitHub OIDC deploys, same AWS account, separate stack.
- **Tools the agents may use**: NWS weather alerts API (free) for the weather-moment agent; a Reddit data source TBD (see risks).
- **Cost**: AWS infrastructure well under $2 a month; Claude API roughly $5 to $15 a month for 4 to 5 agents (estimate);
  local Claude Code runs use the subscription instead of API tokens.

## Layout (target)

```
agents/  brand/  product-facts.md  queue/  performance.md  docs/
packages/runner  packages/api  packages/web  infra/  cli/  .claude/skills/
```

## Phases
- **Phase 0 (done 2026-12-14)**: this repo, brand, product facts, local video-script agent, launch script bank.
- **Phase 1 (built 2026-12-14, not deployed)**: infra, runner, API, DynamoDB, GUI (Inbox, Agents, Runs, Spend), weather-moment
  agent, CLI publisher. Differences from the plan above: backend is one package (`packages/backend`) holding both Lambdas;
  sign-in uses Cognito's hosted page (it handles the password and the MFA setup); the weather-moment agent runs a code
  precheck on the NWS alerts API and skips the model entirely on quiet days; GitHub OIDC deploys are not set up (there is no
  remote yet), so the first deploys are `npm run deploy` from a laptop; the Batch API and Bedrock are not used.
- **Phase 2a (built 2026-12-14, not deployed)**: the `reddit-reply` agent. Deviations from the Reddit plan: (1) intake is a
  person pasting the thread link and text (GUI Threads page) or `cli/add-thread.mjs` / `POST /ingest/threads`, not email: the
  free keyword-alert services send email only, and receiving email needs a domain you own and an SES receipt rule set, which is
  account-wide; (2) triage and drafting are one Sonnet call per run (the model drafts or skips each thread), with the cheap
  parts done in code before it: unlisted subreddit, week-old thread, daily cap and one-per-subreddit are skipped for $0;
  (3) code enforces the reply rules (disclosure, no link or mention where the subreddit's rules are unread or stale, no
  usernames, emoji, hashtags) and re-checks when a draft is edited. Threads are kept 30 days, usernames removed on the way in.
  Also built on 2026-12-14: the subreddit rules and the agents' input limits are editable in the GUI (stored in DynamoDB; the
  file in git only seeds the first list), an Overview page, one-off run options, direct links from drafts to threads (and a
  one-click "open thread and copy reply"), and the site at `weatherpointagents.trieasapps.com` (certificate, alias and DNS
  records made by the stack in the existing Route 53 zone). **Finding threads is still manual**: there is no discovery without
  Reddit data access, so the thread link in a draft is one you pasted.
- **Phase 2b (after launch)**: analytics (Instagram Graph API insights; manual TikTok numbers at first), App Store
  review-reply agent (App Store Connect API).

## Open decisions
1. **Reddit data access**: **not used.** Secondary sources (not Reddit's own pages) say new API clients need approval and
   commercial use needs a contract, so Phase 2a has the owner paste threads in. If Reddit approves an application for read-only
   monitoring, a fetcher can feed the same Threads list; nothing else changes.
2. Anthropic API key vs Bedrock: **API key chosen** for Phase 1 (SSM SecureString).
3. Custom domain or the default CloudFront URL: **default CloudFront URL** for now.
4. Monthly spend cap: **$10** default, editable in the GUI.
