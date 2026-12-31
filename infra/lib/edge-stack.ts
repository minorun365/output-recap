import * as cdk from 'aws-cdk-lib';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import type { Construct } from 'constructs';

// CloudFront に付ける WAF（バージニア北部でしか作れないので、ここだけ us-east-1）。
// 回数の上限は3か所：ここ（IP ごと）、Lambda（IP ごとの1日）、Lambda（全体の1日）。
export const WEB_ACL_ARN_PARAM = '/matome-taro/edge/web-acl-arn';

export class EdgeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps & { origins: string[] }) {
    super(scope, id, props);
    const visibility = (name: string) => ({
      cloudWatchMetricsEnabled: true,
      metricName: name,
      sampledRequestsEnabled: true,
    });
    // count だけにする規則：本文は JSON で、Lambda が形と長さを検査する。
    // 本文の大きさ（8KB まで）の規則は、別の端末へ渡す状態（数十KB）を止めてしまう
    const managed = (priority: number, name: string, countOnly: string[] = []) => ({
      name,
      priority,
      overrideAction: { none: {} },
      visibilityConfig: visibility(name),
      statement: {
        managedRuleGroupStatement: {
          vendorName: 'AWS',
          name,
          ...(countOnly.length
            ? { ruleActionOverrides: countOnly.map((n) => ({ name: n, actionToUse: { count: {} } })) }
            : {}),
        },
      },
    });
    const match = (fieldToMatch: object, positionalConstraint: string, searchString: string, lower = false) => ({
      byteMatchStatement: {
        fieldToMatch,
        positionalConstraint,
        searchString,
        textTransformations: [{ priority: 0, type: lower ? 'LOWERCASE' : 'NONE' }],
      },
    });
    const isPost = match({ method: {} }, 'EXACTLY', 'POST');
    const isApi = match({ uriPath: {} }, 'STARTS_WITH', '/api/');
    const isClaim = match({ uriPath: {} }, 'EXACTLY', '/api/handoff/claim');
    // 画面から送った POST には、ブラウザが必ず Origin を付ける。付かない・よそのページからの送信は断る
    const fromOurPage = {
      orStatement: {
        statements: [
          ...props.origins.map((o) => match({ singleHeader: { Name: 'origin' } }, 'EXACTLY', o, true)),
          match({ singleHeader: { Name: 'origin' } }, 'STARTS_WITH', 'http://localhost:', true),
        ],
      },
    };
    const block = (code: number, key: string) => ({
      block: { customResponse: { responseCode: code, customResponseBodyKey: key } },
    });

    const acl = new wafv2.CfnWebACL(this, 'WebAcl', {
      name: 'matome-taro-web',
      description: 'matome-taro CloudFront',
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: visibility('matome-taro-web'),
      customResponseBodies: {
        too_many: {
          contentType: 'APPLICATION_JSON',
          content: JSON.stringify({ error: 'per_ip', message: '少し間をあけてから、もう一度お試しください。' }),
        },
        forbidden: {
          contentType: 'APPLICATION_JSON',
          content: JSON.stringify({ error: 'forbidden', message: 'このアプリの画面から送ってください。' }),
        },
      },
      rules: [
        // 合言葉の総当たりを入口で止める（ここから下の回数の上限は見本の値）
        {
          name: 'claim-per-ip',
          priority: 1,
          action: block(429, 'too_many'),
          visibilityConfig: visibility('claim-per-ip'),
          statement: {
            rateBasedStatement: {
              limit: 10,
              evaluationWindowSec: 300,
              aggregateKeyType: 'IP',
              scopeDownStatement: isClaim,
            },
          },
        },
        // API への POST（1人の1回分は集める9回・一言1回・投稿1回ほど）
        {
          name: 'api-post-per-ip',
          priority: 2,
          action: block(429, 'too_many'),
          visibilityConfig: visibility('api-post-per-ip'),
          statement: {
            rateBasedStatement: {
              limit: 100,
              evaluationWindowSec: 300,
              aggregateKeyType: 'IP',
              scopeDownStatement: { andStatement: { statements: [isPost, isApi] } },
            },
          },
        },
        // 画面の読み込みも含めた全体
        {
          name: 'all-per-ip',
          priority: 3,
          action: block(429, 'too_many'),
          visibilityConfig: visibility('all-per-ip'),
          statement: { rateBasedStatement: { limit: 1000, evaluationWindowSec: 300, aggregateKeyType: 'IP' } },
        },
        {
          name: 'api-post-foreign-origin',
          priority: 4,
          action: block(403, 'forbidden'),
          visibilityConfig: visibility('api-post-foreign-origin'),
          statement: {
            andStatement: {
              statements: [isPost, isApi, { notStatement: { statement: fromOurPage } }],
            },
          },
        },
        managed(10, 'AWSManagedRulesAmazonIpReputationList'),
        managed(11, 'AWSManagedRulesKnownBadInputsRuleSet'),
        managed(12, 'AWSManagedRulesCommonRuleSet', [
          'SizeRestrictions_BODY',
          'CrossSiteScripting_BODY',
          'GenericRFI_BODY',
          'GenericLFI_BODY',
          'EC2MetaDataSSRF_BODY',
        ]),
      ],
    });
    // 遮断した要求だけを90日残す（時刻・IP・UA・URL・当たった規則）。通した利用者の要求は記録しない。
    // ロググループ名は aws-waf-logs- で始める決まり
    const blockedLogs = new logs.LogGroup(this, 'BlockedLogs', {
      logGroupName: 'aws-waf-logs-matome-taro-blocked',
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    // WAF からの書き込みの許可。自動では付かず、無いと設定は通るのに記録が届かない
    const allowWrite = new logs.CfnResourcePolicy(this, 'BlockedLogsWrite', {
      policyName: 'matome-taro-waf-logs',
      policyDocument: JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: { Service: 'delivery.logs.amazonaws.com' },
            Action: ['logs:CreateLogStream', 'logs:PutLogEvents'],
            Resource: `arn:aws:logs:us-east-1:${this.account}:log-group:aws-waf-logs-matome-taro-blocked:*`,
            Condition: { StringEquals: { 'aws:SourceAccount': this.account } },
          },
        ],
      }),
    });
    const logging = new wafv2.CfnLoggingConfiguration(this, 'BlockedLogging', {
      resourceArn: acl.attrArn,
      logDestinationConfigs: [
        cdk.Stack.of(this).formatArn({
          service: 'logs',
          resource: 'log-group',
          resourceName: blockedLogs.logGroupName,
          arnFormat: cdk.ArnFormat.COLON_RESOURCE_NAME,
        }),
      ],
      redactedFields: [{ singleHeader: { Name: 'cookie' } }, { singleHeader: { Name: 'authorization' } }],
      loggingFilter: {
        DefaultBehavior: 'DROP',
        Filters: [
          { Behavior: 'KEEP', Requirement: 'MEETS_ANY', Conditions: [{ ActionCondition: { Action: 'BLOCK' } }] },
        ],
      },
    });
    logging.addResourceDependency(allowWrite);
    // アプリのスタック（東京）はリージョンをまたいで参照できないので、ARN を SSM に置き、
    // infra/scripts/domain.py が infra/.edge.json へ写す
    new ssm.StringParameter(this, 'WebAclArnParam', { parameterName: WEB_ACL_ARN_PARAM, stringValue: acl.attrArn });
    new cdk.CfnOutput(this, 'WebAclArn', { value: acl.attrArn });
  }
}
