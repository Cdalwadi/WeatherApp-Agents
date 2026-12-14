import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53Targets from "aws-cdk-lib/aws-route53-targets";
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat, type BundlingOptions } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as scheduler from "aws-cdk-lib/aws-scheduler";
import type { Construct } from "constructs";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SSM_PREFIX = "weatherpoint-marketing";

export interface MarketingStackProps extends StackProps {
  /** Where AWS Budgets writes when the month's bill passes 80% of the backstop. Optional. */
  alertEmail?: string;
  /**
   * A name for the site in a Route 53 zone of this account, for example weatherpointagents.trieasapps.com. The stack makes
   * the certificate (validated through the same zone), the CloudFront alias and the A/AAAA records. Needs us-east-1, where
   * CloudFront certificates must live. Omit to use the generated CloudFront address.
   */
  customDomain?: { domainName: string; hostedZoneId: string; hostedZoneName: string };
}

interface AgentFile {
  name: string;
  enabled: boolean;
  schedule: string;
  scheduleTimezone: string;
}

function readAgents(): AgentFile[] {
  const dir = join(root, "agents");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "config.json")))
    .map((d) => {
      const c = JSON.parse(readFileSync(join(dir, d.name, "config.json"), "utf8"));
      return { name: d.name, enabled: c.enabled === true, schedule: c.schedule, scheduleTimezone: c.scheduleTimezone ?? "America/New_York" };
    })
    .filter((a) => typeof a.schedule === "string" && a.schedule.length > 0);
}

export class MarketingStack extends Stack {
  constructor(scope: Construct, id: string, props: MarketingStackProps) {
    super(scope, id, props);
    const { account, region } = this;
    const custom = props.customDomain;
    if (custom && region !== "us-east-1") {
      throw new Error(`A custom domain needs the stack in us-east-1 (CloudFront certificates live there); this one is in ${region}.`);
    }
    const zone = custom
      ? route53.HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId: custom.hostedZoneId, zoneName: custom.hostedZoneName })
      : undefined;
    // DNS validation through the same zone: CDK adds and later removes the validation record, no manual step.
    const certificate = custom && zone
      ? new acm.Certificate(this, "Certificate", { domainName: custom.domainName, validation: acm.CertificateValidation.fromDns(zone) })
      : undefined;

    // ---------------------------------------------------------------- data
    const table = new dynamodb.Table(this, "Table", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    table.addGlobalSecondaryIndex({
      indexName: "gsi1",
      partitionKey: { name: "gsi1pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "gsi1sk", type: dynamodb.AttributeType.STRING },
    });

    // The two secrets are SecureString parameters made by hand (CloudFormation cannot create one); see docs/DEPLOY.md.
    const secretsArn = `arn:aws:ssm:${region}:${account}:parameter/${SSM_PREFIX}/*`;

    // ------------------------------------------------------------- Lambdas
    // The agents' prompts and the brand files are copied next to each handler, so a prompt change ships with a deploy.
    const bundling: BundlingOptions = {
      format: OutputFormat.ESM,
      target: "node22",
      minify: true,
      sourceMap: true,
      mainFields: ["module", "main"],
      externalModules: ["@aws-sdk/*"],
      banner: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);",
      commandHooks: {
        beforeBundling: () => [],
        beforeInstall: () => [],
        afterBundling: (inputDir: string, outputDir: string) => [
          `mkdir -p ${outputDir}/content/queue`,
          `cp -R ${inputDir}/agents ${outputDir}/content/agents`,
          `cp -R ${inputDir}/brand ${outputDir}/content/brand`,
          `cp ${inputDir}/product-facts.md ${inputDir}/performance.md ${outputDir}/content/`,
          `cp ${inputDir}/queue/_TEMPLATE*.md ${outputDir}/content/queue/`,
        ],
      },
    };
    const common = {
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      projectRoot: root,
      depsLockFilePath: join(root, "package-lock.json"),
      bundling,
      handler: "handler",
    };

    const runner = new NodejsFunction(this, "Runner", {
      ...common,
      entry: join(root, "packages/backend/src/handlers/runner.ts"),
      timeout: Duration.minutes(5),
      memorySize: 512,
      logGroup: new LogGroup(this, "RunnerLogs", { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      retryAttempts: 0, // a failed run must never silently run (and bill) again
      environment: { TABLE_NAME: table.tableName, ANTHROPIC_KEY_PARAM: `/${SSM_PREFIX}/anthropic-api-key` },
    });
    table.grantReadWriteData(runner);
    runner.addToRolePolicy(new iam.PolicyStatement({ actions: ["ssm:GetParameter"], resources: [secretsArn] }));

    const schedulerRole = new iam.Role(this, "SchedulerRole", { assumedBy: new iam.ServicePrincipal("scheduler.amazonaws.com") });
    runner.grantInvoke(schedulerRole);

    const api = new NodejsFunction(this, "Api", {
      ...common,
      entry: join(root, "packages/backend/src/handlers/api.ts"),
      logGroup: new LogGroup(this, "ApiLogs", { retention: RetentionDays.ONE_MONTH, removalPolicy: RemovalPolicy.DESTROY }),
      timeout: Duration.seconds(20),
      memorySize: 256,
      environment: {
        TABLE_NAME: table.tableName,
        RUNNER_FUNCTION: runner.functionName,
        INGEST_KEY_PARAM: `/${SSM_PREFIX}/ingest-key`,
        ANTHROPIC_KEY_PARAM: `/${SSM_PREFIX}/anthropic-api-key`,
      },
    });
    table.grantReadWriteData(api);
    runner.grantInvoke(api);
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ["ssm:GetParameter"], resources: [secretsArn] }));
    // The GUI can replace the Claude key. Write access is to that one parameter, not the prefix.
    api.addToRolePolicy(new iam.PolicyStatement({
      actions: ["ssm:PutParameter"],
      resources: [`arn:aws:ssm:${region}:${account}:parameter/${SSM_PREFIX}/anthropic-api-key`],
    }));
    api.addToRolePolicy(new iam.PolicyStatement({
      actions: ["scheduler:GetSchedule", "scheduler:UpdateSchedule"],
      resources: [`arn:aws:scheduler:${region}:${account}:schedule/default/wpm-*`],
    }));
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ["iam:PassRole"], resources: [schedulerRole.roleArn] }));

    // ----------------------------------------------------------- schedules
    // `enabled` in an agent's config.json only seeds the first deploy; after that the GUI owns the on/off state.
    for (const agent of readAgents()) {
      new scheduler.CfnSchedule(this, `Schedule-${agent.name}`, {
        name: `wpm-${agent.name}`,
        description: `Runs the ${agent.name} marketing agent`,
        scheduleExpression: agent.schedule,
        scheduleExpressionTimezone: agent.scheduleTimezone,
        state: agent.enabled ? "ENABLED" : "DISABLED",
        flexibleTimeWindow: { mode: "OFF" },
        target: {
          arn: runner.functionArn,
          roleArn: schedulerRole.roleArn,
          input: JSON.stringify({ agent: agent.name, trigger: "schedule" }),
          retryPolicy: { maximumRetryAttempts: 0 },
        },
      });
    }

    // ---------------------------------------------------------------- web
    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    const apiHost = `*.execute-api.${region}.amazonaws.com`;
    const headers = new cloudfront.ResponseHeadersPolicy(this, "Headers", {
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          override: true,
          contentSecurityPolicy: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://${apiHost} https://*.amazoncognito.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
        },
        strictTransportSecurity: { override: true, accessControlMaxAge: Duration.days(365), includeSubdomains: true },
        contentTypeOptions: { override: true },
        frameOptions: { override: true, frameOption: cloudfront.HeadersFrameOption.DENY },
        referrerPolicy: { override: true, referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER },
      },
    });
    const distribution = new cloudfront.Distribution(this, "Site", {
      defaultRootObject: "index.html",
      domainNames: custom ? [custom.domainName] : undefined,
      certificate,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: headers,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.seconds(0) },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: Duration.seconds(0) },
      ],
    });
    const generatedUrl = `https://${distribution.distributionDomainName}`;
    const siteUrl = custom ? `https://${custom.domainName}` : generatedUrl;
    if (custom && zone) {
      const target = route53.RecordTarget.fromAlias(new route53Targets.CloudFrontTarget(distribution));
      new route53.ARecord(this, "AliasRecordV4", { zone, recordName: custom.domainName, target });
      new route53.AaaaRecord(this, "AliasRecordV6", { zone, recordName: custom.domainName, target });
    }

    // ---------------------------------------------------------------- auth
    const pool = new cognito.UserPool(this, "Pool", {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      mfa: cognito.Mfa.REQUIRED,
      mfaSecondFactor: { otp: true, sms: false },
      passwordPolicy: { minLength: 14, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const domainPrefix = `wpm-${account}`;
    const poolDomain = pool.addDomain("Domain", { cognitoDomain: { domainPrefix } });
    const client = pool.addClient("WebClient", {
      generateSecret: false,
      authFlows: {},
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
        // The generated CloudFront address stays valid too, so a bookmark to it still signs in.
        callbackUrls: [...new Set([`${siteUrl}/`, `${generatedUrl}/`]), "http://localhost:5173/"],
        logoutUrls: [...new Set([`${siteUrl}/`, `${generatedUrl}/`]), "http://localhost:5173/"],
      },
      idTokenValidity: Duration.hours(8),
      accessTokenValidity: Duration.hours(8),
      preventUserExistenceErrors: true,
    });

    // ----------------------------------------------------------------- API
    const httpApi = new apigw.HttpApi(this, "HttpApi", {
      corsPreflight: {
        allowOrigins: [...new Set([siteUrl, generatedUrl]), "http://localhost:5173"],
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.PUT, apigw.CorsHttpMethod.POST],
        allowHeaders: ["authorization", "content-type"],
        maxAge: Duration.hours(1),
      },
    });
    const integration = new HttpLambdaIntegration("ApiIntegration", api);
    const authorizer = new HttpJwtAuthorizer("Jwt", `https://cognito-idp.${region}.amazonaws.com/${pool.userPoolId}`, {
      jwtAudience: [client.userPoolClientId],
    });
    // The CLI publishes local drafts and hands in Reddit threads here with an API key (checked in the Lambda), so these
    // two routes have no JWT.
    httpApi.addRoutes({ path: "/ingest/drafts", methods: [apigw.HttpMethod.POST], integration });
    httpApi.addRoutes({ path: "/ingest/threads", methods: [apigw.HttpMethod.POST], integration });
    httpApi.addRoutes({
      path: "/{proxy+}",
      methods: [apigw.HttpMethod.GET, apigw.HttpMethod.PUT, apigw.HttpMethod.POST],
      integration,
      authorizer,
    });
    const stage = httpApi.defaultStage?.node.defaultChild as apigw.CfnStage | undefined;
    if (stage) stage.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };

    // ------------------------------------------------------ web deployment
    const webDist = join(root, "packages/web/dist");
    const config = {
      apiUrl: httpApi.apiEndpoint,
      region,
      cognitoDomain: `${poolDomain.domainName}.auth.${region}.amazoncognito.com`,
      clientId: client.userPoolClientId,
      redirectUri: `${siteUrl}/`,
    };
    if (existsSync(join(webDist, "index.html"))) {
      new s3deploy.BucketDeployment(this, "DeploySite", {
        sources: [s3deploy.Source.asset(webDist), s3deploy.Source.jsonData("config.json", config)],
        destinationBucket: siteBucket,
        distribution,
        distributionPaths: ["/*"],
      });
    } else {
      console.warn("packages/web/dist is missing: run `npm run build:web` first or the site will not be deployed.");
    }

    // ------------------------------------------------------------- budget
    if (props.alertEmail) {
      new budgets.CfnBudget(this, "Backstop", {
        budget: {
          budgetName: "weatherpoint-marketing-backstop",
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount: 15, unit: "USD" },
        },
        notificationsWithSubscribers: [{
          notification: { notificationType: "ACTUAL", comparisonOperator: "GREATER_THAN", threshold: 80, thresholdType: "PERCENTAGE" },
          subscribers: [{ subscriptionType: "EMAIL", address: props.alertEmail }],
        }],
      });
    }

    new CfnOutput(this, "SiteUrl", { value: siteUrl });
    new CfnOutput(this, "GeneratedSiteUrl", { value: generatedUrl });
    new CfnOutput(this, "ApiUrl", { value: httpApi.apiEndpoint });
    new CfnOutput(this, "UserPoolId", { value: pool.userPoolId });
    new CfnOutput(this, "TableName", { value: table.tableName });
  }
}
