import { App } from "aws-cdk-lib";
import { MarketingStack } from "../lib/marketing-stack.js";

const app = new App();

// The site lives at weatherpointagents.trieasapps.com. trieasapps.com is hosted in Route 53 in the same AWS account as the
// WeatherPoint backend (the same zone its stacks use), so the stack can make the certificate and the DNS records itself.
// Deploy with `-c customDomain=none` to use the generated CloudFront address instead.
const customDomain = app.node.tryGetContext("customDomain") === "none"
  ? undefined
  : {
      domainName: (app.node.tryGetContext("customDomain") as string | undefined) ?? "weatherpointagents.trieasapps.com",
      hostedZoneId: (app.node.tryGetContext("hostedZoneId") as string | undefined) ?? "Z0805686DS2RZF0QILWU",
      hostedZoneName: (app.node.tryGetContext("hostedZoneName") as string | undefined) ?? "trieasapps.com",
    };
new MarketingStack(app, "WeatherPointMarketing", {
  // Synthesizing needs no AWS account; a deploy gets the real one from the CLI's credentials.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT ?? "123456789012", region: process.env.CDK_DEFAULT_REGION ?? "us-east-1" },
  alertEmail: app.node.tryGetContext("alertEmail"),
  customDomain,
});
