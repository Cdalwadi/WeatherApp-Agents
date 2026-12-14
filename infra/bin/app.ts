import { App } from "aws-cdk-lib";
import { MarketingStack } from "../lib/marketing-stack.js";

const app = new App();
new MarketingStack(app, "WeatherPointMarketing", {
  // Synthesizing needs no AWS account; a deploy gets the real one from the CLI's credentials.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT ?? "123456789012", region: process.env.CDK_DEFAULT_REGION ?? "us-east-1" },
  alertEmail: app.node.tryGetContext("alertEmail"),
});
