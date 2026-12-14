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

## How the pieces stop spending
- **Kill switch** (Spend page): no agent calls a model while it is on.
- **Monthly cap** (default $10, Spend page) and each agent's **monthly budget** (Agents page): checked before every model call.
- **Quiet days cost nothing**: `weather-moment` checks the National Weather Service first and skips the model.
- A failed run is never retried automatically (scheduler and Lambda retries are off).
- The runner's cost is computed from each response's token usage with the prices in `packages/backend/src/pricing.ts`.
  Update that file if prices change; an unknown model is billed at the dearest known rate.

## Changing things
- **Prompts, brand and product facts** are files in git. Edit them, then `npm run deploy` (they are copied into the Lambdas).
- **Schedule, model, budget, extra instructions, on/off** are changed in the GUI and kept in DynamoDB. `enabled` in an
  agent's `config.json` only sets the first deploy's schedule state.
- A new agent: add `agents/<name>/agent.md` and `config.json` (with a `schedule`), deploy. It appears in the GUI, off.

## Not done yet
- Not deployed or tried against the real Anthropic API, Cognito or EventBridge; unit tests cover the runner, API and claims
  check with a fake model client. First real run is step 4.
- No GitHub repo or OIDC deploy workflow (there is no remote yet).
- Reddit access (Phase 2), analytics and App Store review-reply agents.
- Refusal fallback model routing is not configured; a refused request is recorded as a failed run.
