// 画面から呼ぶ API と、監視ダッシュボードの Lambda
import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import type { Edge } from './app-stack.js';
import { CLAUDE_CREDITS_ENV } from './claude-credits.js';
import { ADMIN_AUTH_DOMAIN, ADMIN_EMAIL, ADMIN_POOL_ID } from './config.js';
import { BRAVE_REGION, BRAVE_WORKLOAD } from './identity-stack.js';

const CONNPASS_PARAM = '/matome-taro/connpass-api-key';

type Tables = { table: dynamodb.Table; events: dynamodb.Table };
type Props = Tables & { siteUrl: string; edge?: Edge; auth?: { domain: string; clientId: string } };

function createApiRole(stack: cdk.Stack, { table, events }: Tables): iam.Role {
  // Claude API の ID 連携を使うときは、このロール名を連携のルールに登録する
  const role = new iam.Role(stack, 'ApiRole', {
    roleName: 'matome-taro-api',
    assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
    managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
  });
  table.grantReadWriteData(role);
  events.grant(role, 'dynamodb:PutItem');
  // 一言の生成：Claude API（ID 連携の証明書を STS からもらう）を先に使い、使えなければ Bedrock
  role.addToPolicy(new iam.PolicyStatement({ actions: ['sts:GetWebIdentityToken'], resources: ['*'] }));
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [
        `arn:${stack.partition}:bedrock:*::foundation-model/anthropic.claude-sonnet-5-6*`,
        `arn:${stack.partition}:bedrock:*:${stack.account}:inference-profile/global.anthropic.claude-sonnet-5-6*`,
      ],
    }),
  );
  // Web 検索のキー（AgentCore Identity の保管庫 brave）
  const ac = `arn:${stack.partition}:bedrock-agentcore:${BRAVE_REGION}:${stack.account}`;
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ['bedrock-agentcore:GetWorkloadAccessToken'],
      resources: [
        `${ac}:workload-identity-directory/default`,
        `${ac}:workload-identity-directory/default/workload-identity/${BRAVE_WORKLOAD}`,
      ],
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ['bedrock-agentcore:GetResourceApiKey'],
      resources: [
        `${ac}:token-vault/default`,
        `${ac}:token-vault/default/apikeycredentialprovider/brave`,
        `${ac}:workload-identity-directory/default`,
        `${ac}:workload-identity-directory/default/workload-identity/${BRAVE_WORKLOAD}`,
      ],
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ['secretsmanager:GetSecretValue'],
      resources: [
        `arn:${stack.partition}:secretsmanager:${BRAVE_REGION}:${stack.account}:secret:bedrock-agentcore-identity!default/apikey/brave-*`,
      ],
    }),
  );

  // connpass の API キー（SSM の SecureString に手で入れる。無い間は Web 検索で集める）
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ['ssm:GetParameter'],
      resources: [`arn:${stack.partition}:ssm:${stack.region}:${stack.account}:parameter${CONNPASS_PARAM}`],
    }),
  );
  return role;
}

export function createApi(stack: cdk.Stack, props: Props): lambda.FunctionUrl {
  const { table, events, edge, auth } = props;
  const role = createApiRole(stack, props);
  const api = new lambda.Function(stack, 'Api', {
    functionName: 'matome-taro-api',
    // Lambda で使える最新の Node.js
    runtime: lambda.Runtime.NODEJS_26_X,
    architecture: lambda.Architecture.ARM_64,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('dist/api'),
    role,
    // カード画像を描くときに書体（約11MB）を読むので、メモリを多めに取る
    memorySize: 2048, // カード画像の描画（Satori と resvg）は CPU で決まる。1024 で 1.8 秒かかっていた
    timeout: cdk.Duration.seconds(30),
    // 大量に呼ばれても、同時に動く数をここで止める。値は見本で、利用者の数に合わせて決める
    reservedConcurrentExecutions: 10,
    logGroup: new logs.LogGroup(stack, 'ApiLogs', {
      logGroupName: '/aws/lambda/matome-taro-api',
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    }),
    environment: {
      TABLE: table.tableName,
      EVENTS_TABLE: events.tableName,
      SITE_URL: props.siteUrl,
      EXTRA_ORIGINS: 'http://localhost:5173',
      HASH_SALT: edge?.salt ?? 'dev',
      BRAVE_WORKLOAD,
      BRAVE_REGION,
      CONNPASS_PARAM,
      CLAUDE_CREDITS: CLAUDE_CREDITS_ENV,
      ANTHROPIC_PRIMARY: 'on',
      ...(auth ? { AUTH_DOMAIN: auth.domain, AUTH_CLIENT_ID: auth.clientId } : {}),
    },
  });
  // 関数 URL は CloudFront の署名付きの呼び出しだけを受ける（直接の呼び出しは 403）
  return api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });
}

// 監視ダッシュボード（/admin/）。管理者用のユーザープールを渡したときだけ作る（api/src/admin/admin.ts）
export function createAdmin(stack: cdk.Stack, { table, events, siteUrl, edge }: Props): lambda.FunctionUrl | undefined {
  if (!ADMIN_POOL_ID) return undefined;
  const admin = new lambda.Function(stack, 'Admin', {
    functionName: 'matome-taro-admin',
    runtime: lambda.Runtime.NODEJS_26_X,
    architecture: lambda.Architecture.ARM_64,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('dist/admin'),
    memorySize: 512,
    timeout: cdk.Duration.seconds(30), // cost.ts の MEM と同じ値にする
    logGroup: new logs.LogGroup(stack, 'AdminLogs', {
      logGroupName: '/aws/lambda/matome-taro-admin',
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    }),
    environment: {
      TABLE: table.tableName,
      EVENTS_TABLE: events.tableName,
      SITE_URL: siteUrl,
      HASH_SALT: edge?.salt ?? 'dev',
      ADMIN_EMAIL,
      ADMIN_POOL_ID,
      ADMIN_AUTH_DOMAIN,
      MEASURE_SINCE: '2026-12-21',
    },
  });
  events.grant(admin, 'dynamodb:Query');
  table.grant(admin, 'dynamodb:BatchGetItem');
  admin.addToRolePolicy(
    new iam.PolicyStatement({
      actions: ['cloudwatch:GetMetricData', 'cloudfront:ListDistributions'],
      resources: ['*'],
    }),
  );
  admin.addToRolePolicy(
    new iam.PolicyStatement({
      actions: ['cognito-idp:ListUserPoolClients'],
      resources: [
        `arn:${stack.partition}:cognito-idp:${ADMIN_POOL_ID.split('_')[0]}:${stack.account}:userpool/${ADMIN_POOL_ID}`,
      ],
    }),
  );
  return admin.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });
}
