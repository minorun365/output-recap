import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';
import { createDelivery } from './delivery.js';
import { createAdmin, createApi } from './functions.js';
import { createLogin } from './login.js';

export type Edge = {
  domain: string;
  certificateArn: string;
  webAclArn: string;
  salt: string;
  // Google ログイン（infra/scripts/domain.py の auth-cert と google-idp が足す。無ければログインなしで配る）
  authDomain?: string;
  authCertificateArn?: string;
  googleClientId?: string;
};

export class AppStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps & { edge?: Edge; siteUrl: string }) {
    super(scope, id, props);
    const { edge, siteUrl } = props;

    // 続き・合言葉・結果・取得の使い回し・回数の記録を1つの表に置き、期限（ttl）で自動的に消す
    const table = new dynamodb.Table(this, 'Table', {
      tableName: 'matome-taro',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // 利用の記録（監視ダッシュボードの元。api/src/events.ts）。日付（d）ごとの区画に、時刻（s）の順で1回の呼び出し1行を置き、400日で消す。
    // 媒体の ID・IP・Xの名前は入れない。作り直すと過去の記録が消えるので、スタックを消しても残す
    const events = new dynamodb.Table(this, 'Events', {
      tableName: 'matome-taro-events',
      partitionKey: { name: 'd', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 's', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const auth = createLogin(this, siteUrl, edge);
    const apiUrl = createApi(this, { table, events, siteUrl, edge, auth });
    const adminUrl = createAdmin(this, { table, events, siteUrl, edge });
    const distribution = createDelivery(this, { apiUrl, adminUrl, edge });

    new cdk.CfnOutput(this, 'DistributionDomain', { value: distribution.distributionDomainName });
    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
  }
}
