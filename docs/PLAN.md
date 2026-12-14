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
- **Phase 1**: infra, runner, API, DynamoDB, GUI (Inbox + Agents), weather-moment agent.
- **Phase 2 (after launch)**: Reddit listening, analytics (Instagram Graph API insights; manual TikTok numbers at first),
  App Store review-reply agent (App Store Connect API).

## Open decisions
1. **Reddit data access** (biggest risk): verify the current API terms for commercial apps before building. Fallbacks: public
   RSS search feeds, or F5Bot keyword emails forwarded into the Lambda.
2. Anthropic API key (recommended) vs Bedrock.
3. Custom domain or the default CloudFront URL.
4. Monthly spend cap (default $10).
