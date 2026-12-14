# Deploy and first run

Nothing here has been deployed yet. Do these steps once, in order. Use the AWS account and region you already use for the
WeatherPoint backend; this is a separate stack (`WeatherPointMarketing`) and does not touch it.

## 0. Prerequisites
- AWS CLI signed in to the account, Node 22+, `npm install` run in this folder.
- The account is CDK-bootstrapped for the region (the app backend probably did this already). If not: `npm run bootstrap -w infra`.
- An Anthropic API key for this system only. In the Anthropic console, put it in its own workspace and set a spend limit
  there as an outside backstop to the cap in the GUI.

## 1. Create the two secrets (CloudFormation cannot make SecureStrings)
Type the key at the prompt so it never lands in your shell history.

```bash
read -s ANTHROPIC_KEY && aws ssm put-parameter --name /weatherpoint-marketing/anthropic-api-key --type SecureString --value "$ANTHROPIC_KEY" && unset ANTHROPIC_KEY
```

```bash
aws ssm put-parameter --name /weatherpoint-marketing/ingest-key --type SecureString --value "$(openssl rand -hex 32)"
```

## 2. Deploy
```bash
npm run deploy -- -c alertEmail=you@example.com
```
`alertEmail` is optional; it adds an AWS Budgets email when the month's AWS bill passes 80% of a $15 backstop.
The deploy builds the GUI, then prints `SiteUrl`, `ApiUrl`, `UserPoolId` and `TableName`.

**The site is served at https://weatherpointagents.trieasapps.com.** `trieasapps.com` is hosted in Route 53 in the same account
as the WeatherPoint backend, so the deploy itself creates an ACM certificate (validated by a temporary record in that zone,
removed afterwards), the CloudFront alias, and an A and an AAAA record for `weatherpointagents` in the live `trieasapps.com`
zone. That is a change to your production DNS zone, so look at `npm run diff -w infra` first if you want to see it. It needs
the stack in `us-east-1` and the same account as the zone (the zone id is in `infra/bin/app.ts`, the same one the app's
stacks use). To skip the domain and use the generated CloudFront address, add `-c customDomain=none`. The generated address
keeps working for sign-in either way (printed as `GeneratedSiteUrl`).

## 3. Create your one sign-in
Self-sign-up is off. Create the user yourself (a temporary password is emailed):

```bash
aws cognito-idp admin-create-user --user-pool-id <UserPoolId> --username you@example.com --user-attributes Name=email,Value=you@example.com Name=email_verified,Value=true
```
Open `SiteUrl`, sign in, choose a password, and set up the authenticator app (MFA is required).

## 4. Try it before switching anything on
In **Agents**, press **Run now** on `video-script`. A run takes about a minute; check **Runs** (cost, tokens, log) and **Inbox**.
Then **Spend** shows the month's cost. Every agent starts **off**; the toggle turns its schedule on.

## 5. Publish a locally written draft to the same Inbox (optional)
```bash
aws ssm get-parameter --name /weatherpoint-marketing/ingest-key --with-decryption --query Parameter.Value --output text
```
Then, in this folder:
```bash
MARKETING_API_URL=<ApiUrl> MARKETING_INGEST_KEY=<that value> node cli/publish-draft.mjs queue/<file>.md
```

## 6. The Reddit reply agent (`reddit-reply`)
1. In the GUI, **Subreddits**: add each subreddit you want replies for, read its rules and sidebar yourself (the page links to
   them), press **I read the rules today**, and set what the rules allow (mention the app: never / only if asked / if it fits;
   links yes or no). Until you have read them, and again 90 days after, the system treats a subreddit as "do not mention the app,
   no links". A subreddit not on the list is never drafted for. The list is saved in the cloud; `brand/reddit-subreddits.json`
   in git is only the starting list.
2. In the GUI, **Threads**: paste a thread's link and its text, **Add thread**, then **Draft replies now** (or switch the agent
   on for a daily 10 AM run; with nothing new it is skipped and costs nothing). Drafts appear in the Inbox with the thread link
   and **Open thread and copy reply**: one click opens the Reddit thread in a new tab and copies the reply, you paste and post it
   yourself from your own account, then mark it posted.
3. From a terminal instead: `MARKETING_API_URL=<ApiUrl> MARKETING_INGEST_KEY=<key> node cli/add-thread.mjs <thread url> < thread.txt`.

Limits: 5 threads a run, 3 drafts a day, one thread per subreddit per day; a thread nobody answers for 7 days is skipped;
everything is deleted after 30 days. Usernames are removed from pasted text before it is stored.

## How the pieces stop spending
- **Kill switch** (Spend page): no agent calls a model while it is on.
- **Monthly cap** (default $10, Spend page) and each agent's **monthly budget** (Agents page): checked before every model call.
- **Quiet days cost nothing**: `weather-moment` checks the National Weather Service first and skips the model.
- A failed run is never retried automatically (scheduler and Lambda retries are off).
- The runner's cost is computed from each response's token usage with the prices in `packages/backend/src/pricing.ts`.
  Update that file if prices change; an unknown model is billed at the dearest known rate.

## What the GUI can change
(The **Instructions** page in the GUI has a tab for each agent and feature, with how it works and a how-to guide. Keep it in step with the pages and agents: it is `packages/web/src/pages/Instructions.tsx`.)

- **Overview**: drafts to review, replies ready to post, threads waiting, spend, each agent's last run, **Run now**.
- **Inbox / Threads**: read, edit, approve and mark drafts; paste threads in.
- **Subreddits**: the Reddit list above.
- **Agents**: on/off (the EventBridge schedule), schedule, model, monthly budget, extra instructions, drafts per run, Reddit limits
  (threads per run, drafts per day), platform, and **Run now** with a one-off feature or timely angle.
- **Runs**: every run's result, cost and log, with links to the drafts it made. **Spend**: kill switch and monthly cap.

## Changing things
- **Prompts, brand and product facts** are files in git. Edit them, then `npm run deploy` (they are copied into the Lambdas).
- **Schedule, model, budget, extra instructions, on/off** are changed in the GUI and kept in DynamoDB. `enabled` in an
  agent's `config.json` only sets the first deploy's schedule state.
- A new agent: add `agents/<name>/agent.md` and `config.json` (with a `schedule`), deploy. It appears in the GUI, off.

## Not done yet
- Not deployed or tried against the real Anthropic API, Cognito or EventBridge; unit tests cover the runner, API and claims
  check with a fake model client. First real run is step 4.
- No GitHub repo or OIDC deploy workflow (there is no remote yet).
- Email intake for Reddit alerts (needs a domain you own and an SES receipt rule set, which is account-wide), and any Reddit API
  fetching (approval-gated). Analytics and App Store review-reply agents.
- `reddit-reply` has not been run against the real API: check the first drafts against the subreddit's rules by eye.
- Refusal fallback model routing is not configured; a refused request is recorded as a failed run.
