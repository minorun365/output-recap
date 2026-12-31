import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import type { Construct } from 'constructs';
import { CLAUDE_CREDITS_ENV } from './claude-credits.js';
import { ADMIN_AUTH_DOMAIN, ADMIN_EMAIL, ADMIN_POOL_ID } from './config.js';
import { BRAVE_REGION, BRAVE_WORKLOAD } from './identity-stack.js';

const CONNPASS_PARAM = '/matome-taro/connpass-api-key';

export type Edge = { domain: string; certificateArn: string; webAclArn: string; salt: string;
  // Google ログイン（infra/scripts/domain.py の auth-cert と google-idp が足す。無ければログインなしで配る）
  authDomain?: string; authCertificateArn?: string; googleClientId?: string };

export class AppStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps & { edge?: Edge; siteUrl: string }) {
    super(scope, id, props);
    const { edge } = props;

    // 続き・合言葉・結果・取得の使い回し・回数の記録を1つの表に置き、期限（ttl）で自動的に消す
    const table = new dynamodb.Table(this, 'Table', {
      tableName: 'matome-taro', partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'ttl', removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // 利用の記録（監視ダッシュボードの元。api/src/events.ts）。日付（d）ごとの区画に、時刻（s）の順で1回の呼び出し1行を置き、400日で消す。
    // 媒体の ID・IP・Xの名前は入れない。作り直すと過去の記録が消えるので、スタックを消しても残す
    const events = new dynamodb.Table(this, 'Events', {
      tableName: 'matome-taro-events', partitionKey: { name: 'd', type: dynamodb.AttributeType.STRING }, sortKey: { name: 's', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'ttl', removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Claude API の ID 連携を使うときは、このロール名を連携のルールに登録する
    const role = new iam.Role(this, 'ApiRole', {
      roleName: 'matome-taro-api', assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
    });
    table.grantReadWriteData(role);
    events.grant(role, 'dynamodb:PutItem');
    // 一言の生成：Claude API（ID 連携の証明書を STS からもらう）を先に使い、使えなければ Bedrock
    role.addToPolicy(new iam.PolicyStatement({ actions: ['sts:GetWebIdentityToken'], resources: ['*'] }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [`arn:${this.partition}:bedrock:*::foundation-model/anthropic.claude-sonnet-5-6*`, `arn:${this.partition}:bedrock:*:${this.account}:inference-profile/global.anthropic.claude-sonnet-5-6*`],
    }));
    // Web 検索のキー（AgentCore Identity の保管庫 brave）
    const ac = `arn:${this.partition}:bedrock-agentcore:${BRAVE_REGION}:${this.account}`;
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock-agentcore:GetWorkloadAccessToken'],
      resources: [`${ac}:workload-identity-directory/default`, `${ac}:workload-identity-directory/default/workload-identity/${BRAVE_WORKLOAD}`],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock-agentcore:GetResourceApiKey'],
      resources: [`${ac}:token-vault/default`, `${ac}:token-vault/default/apikeycredentialprovider/brave`,
        `${ac}:workload-identity-directory/default`, `${ac}:workload-identity-directory/default/workload-identity/${BRAVE_WORKLOAD}`],
    }));
    role.addToPolicy(new iam.PolicyStatement({
      actions: ['secretsmanager:GetSecretValue'],
      resources: [`arn:${this.partition}:secretsmanager:${BRAVE_REGION}:${this.account}:secret:bedrock-agentcore-identity!default/apikey/brave-*`],
    }));

    // connpass の API キー（SSM の SecureString に手で入れる。無い間は Web 検索で集める）
    role.addToPolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [`arn:${this.partition}:ssm:${this.region}:${this.account}:parameter${CONNPASS_PARAM}`] }));

    // Google ログイン：続きを Google アカウントにひも付けて預けるためだけに使う。
    // 受け取るのは Google が付ける利用者の番号（sub）だけで、メールアドレスも名前も求めない。
    // 利用者の番号で預けた続きを引くので、作り直すと全員の続きが引けなくなる。消さない設定にする
    let auth: { domain: string; clientId: string } | undefined;
    if (edge?.authDomain && edge.authCertificateArn) {
      const pool = new cognito.UserPool(this, 'Users', {
        userPoolName: 'matome-taro', selfSignUpEnabled: false, signInAliases: { username: true }, mfa: cognito.Mfa.OFF,
        accountRecovery: cognito.AccountRecovery.NONE,
        // 月1万人まで無料の Lite。Google へ回すだけで、Cognito のログイン画面もパスキーも使わない
        featurePlan: cognito.FeaturePlan.LITE,
        deletionProtection: true, removalPolicy: cdk.RemovalPolicy.RETAIN,
      });
      // Google の画面に自分のドメインを出すため、Cognito の既定のドメインではなく自分のドメインを使う
      pool.addDomain('AuthDomain', { customDomain: { domainName: edge.authDomain, certificate: acm.Certificate.fromCertificateArn(this, 'AuthCertificate', edge.authCertificateArn) } });
      // Google の登録は domain.py の google-idp（シークレットを合成結果に残さないため）。登録が済んでからクライアントを作る
      if (edge.googleClientId) {
        const client = pool.addClient('Web', {
          userPoolClientName: 'web', generateSecret: false, preventUserExistenceErrors: true,
          supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.GOOGLE],
          oAuth: { flows: { authorizationCodeGrant: true }, scopes: [cognito.OAuthScope.OPENID],
            callbackUrls: [`${props.siteUrl}/`, 'http://localhost:5173/'] },
          idTokenValidity: cdk.Duration.minutes(5), accessTokenValidity: cdk.Duration.minutes(5), refreshTokenValidity: cdk.Duration.hours(1),
        });
        auth = { domain: edge.authDomain, clientId: client.userPoolClientId };
      }
    }

    const api = new lambda.Function(this, 'Api', {
      functionName: 'matome-taro-api',
      // Node.js 26：2026-12-20 時点で Lambda の最新の実行環境（廃止予定 2029-04-30）
      runtime: lambda.Runtime.NODEJS_26_X, architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler', code: lambda.Code.fromAsset('dist/api'), role,
      // カード画像を描くときに書体（約11MB）を読むので、メモリを多めに取る
      memorySize: 2048, // カード画像の描画（Satori と resvg）は CPU で決まる。1024 で 1.8 秒かかっていた
      timeout: cdk.Duration.seconds(30),
      // 大量に呼ばれても、同時に動く数をここで止める。値は見本で、利用者の数に合わせて決める
      reservedConcurrentExecutions: 10,
      logGroup: new logs.LogGroup(this, 'ApiLogs', { logGroupName: '/aws/lambda/matome-taro-api', retention: logs.RetentionDays.THREE_MONTHS, removalPolicy: cdk.RemovalPolicy.DESTROY }),
      environment: {
        TABLE: table.tableName, EVENTS_TABLE: events.tableName, SITE_URL: props.siteUrl, EXTRA_ORIGINS: 'http://localhost:5173', HASH_SALT: edge?.salt ?? 'dev',
        BRAVE_WORKLOAD, BRAVE_REGION, CONNPASS_PARAM,
        CLAUDE_CREDITS: CLAUDE_CREDITS_ENV, ANTHROPIC_PRIMARY: 'on',
        ...(auth ? { AUTH_DOMAIN: auth.domain, AUTH_CLIENT_ID: auth.clientId } : {}),
      },
    });
    // 関数 URL は CloudFront の署名付きの呼び出しだけを受ける（直接の呼び出しは 403）
    const fnUrl = api.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });

    // 監視ダッシュボード（/admin/）。管理者用のユーザープールを渡したときだけ作る（api/src/admin/admin.ts）
    let adminUrl: lambda.FunctionUrl | undefined;
    if (ADMIN_POOL_ID) {
    const admin = new lambda.Function(this, 'Admin', {
      functionName: 'matome-taro-admin',
      runtime: lambda.Runtime.NODEJS_26_X, architecture: lambda.Architecture.ARM_64,
      handler: 'index.handler', code: lambda.Code.fromAsset('dist/admin'),
      memorySize: 512, timeout: cdk.Duration.seconds(30), // cost.ts の MEM と同じ値にする
      logGroup: new logs.LogGroup(this, 'AdminLogs', { logGroupName: '/aws/lambda/matome-taro-admin', retention: logs.RetentionDays.THREE_MONTHS, removalPolicy: cdk.RemovalPolicy.DESTROY }),
      environment: {
        TABLE: table.tableName, EVENTS_TABLE: events.tableName, SITE_URL: props.siteUrl, HASH_SALT: edge?.salt ?? 'dev',
        ADMIN_EMAIL, ADMIN_POOL_ID, ADMIN_AUTH_DOMAIN, MEASURE_SINCE: '2026-12-21',
      },
    });
    events.grant(admin, 'dynamodb:Query');
    table.grant(admin, 'dynamodb:BatchGetItem');
    admin.addToRolePolicy(new iam.PolicyStatement({ actions: ['cloudwatch:GetMetricData', 'cloudfront:ListDistributions'], resources: ['*'] }));
    admin.addToRolePolicy(new iam.PolicyStatement({ actions: ['cognito-idp:ListUserPoolClients'],
      resources: [`arn:${this.partition}:cognito-idp:${ADMIN_POOL_ID.split('_')[0]}:${this.account}:userpool/${ADMIN_POOL_ID}`] }));
    adminUrl = admin.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.AWS_IAM });
    }

    const bucket = new s3.Bucket(this, 'Web', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY, autoDeleteObjects: true,
    });
    const security = new cloudfront.ResponseHeadersPolicy(this, 'Security', {
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: cdk.Duration.days(365), includeSubdomains: false, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
        contentSecurityPolicy: { override: true, contentSecurityPolicy:
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
      },
    });
    const apiOrigin = origins.FunctionUrlOrigin.withOriginAccessControl(fnUrl);
    // Lambda へ渡すのは、送信元の確認と回数の鍵に使うヘッダーだけ。
    // 本文の署名（x-amz-content-sha256）は CloudFront が自分で渡すので、この一覧には書けない
    // X-Matome-Test は通しの検査が送る鍵（api/src/tester.ts）
    const toApi = new cloudfront.OriginRequestPolicy(this, 'ToApi', {
      // User-Agent は記録で「Xのクローラーか」を見るためだけに渡す（そのものは残さない）。mt_owner は本人の端末の印（監視ダッシュボードが置く）
      headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList('Origin', 'Content-Type', 'CloudFront-Viewer-Address', 'X-Matome-Test', 'User-Agent'),
      queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.none(), cookieBehavior: cloudfront.OriginRequestCookieBehavior.allowList('mt_owner'),
    });
    // 結果のページとカード画像は、Lambda が返す Cache-Control のとおりに CloudFront で持つ
    const fromApi = new cloudfront.CachePolicy(this, 'FromApi', {
      minTtl: cdk.Duration.seconds(0), defaultTtl: cdk.Duration.minutes(5), maxTtl: cdk.Duration.days(365),
      enableAcceptEncodingGzip: true, enableAcceptEncodingBrotli: true,
    });
    const toAdmin = new cloudfront.OriginRequestPolicy(this, 'ToAdmin', {
      headerBehavior: cloudfront.OriginRequestHeaderBehavior.none(),
      queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.all(), cookieBehavior: cloudfront.OriginRequestCookieBehavior.all(),
    });
    const https = cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS;
    const dynamic: cloudfront.BehaviorOptions = { origin: apiOrigin, viewerProtocolPolicy: https, allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED, originRequestPolicy: toApi, responseHeadersPolicy: security };
    const cached: cloudfront.BehaviorOptions = { origin: apiOrigin, viewerProtocolPolicy: https, allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
      cachePolicy: fromApi, originRequestPolicy: toApi, responseHeadersPolicy: security, compress: true };

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'matome-taro',
      defaultRootObject: 'index.html',
      defaultBehavior: { origin: origins.S3BucketOrigin.withOriginAccessControl(bucket), viewerProtocolPolicy: https, compress: true,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED, responseHeadersPolicy: security },
      additionalBehaviors: { '/api/card/*': cached, '/api/*': dynamic, '/r/*': cached, '/og/*': cached,
        ...(adminUrl ? { '/admin*': { origin: origins.FunctionUrlOrigin.withOriginAccessControl(adminUrl), viewerProtocolPolicy: https, allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED, originRequestPolicy: toAdmin, responseHeadersPolicy: security } } : {}) },
      // 403 を画面に差し替える設定は置かない（配信全体に掛かり、API や WAF が返した 403 まで画面の HTML に化けるため）
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      ...(edge ? { domainNames: [edge.domain], certificate: acm.Certificate.fromCertificateArn(this, 'Certificate', edge.certificateArn), webAclId: edge.webAclArn } : {}),
    });

    new s3deploy.BucketDeployment(this, 'DeployAssets', {
      sources: [s3deploy.Source.asset('dist/web', { exclude: ['index.html'] })], destinationBucket: bucket, prune: false,
      cacheControl: [s3deploy.CacheControl.fromString('public, max-age=3600')],
    });
    new s3deploy.BucketDeployment(this, 'DeployIndex', {
      sources: [s3deploy.Source.asset('dist/web', { exclude: ['*', '!index.html'] })], destinationBucket: bucket, prune: false,
      cacheControl: [s3deploy.CacheControl.fromString('no-cache')], distribution, distributionPaths: ['/', '/index.html'],
    });

    new cdk.CfnOutput(this, 'DistributionDomain', { value: distribution.distributionDomainName });
    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
  }
}
