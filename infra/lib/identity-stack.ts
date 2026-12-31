import * as cdk from 'aws-cdk-lib';
import * as agentcore from 'aws-cdk-lib/aws-bedrockagentcore';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import type { Construct } from 'constructs';
import { ADMIN_POOL_ID, DOMAIN } from './config.js';

// Brave Search のキーは AgentCore Identity の保管庫に brave という名前で入れておく（us-west-2）。
// Lambda がキーを読むための名前付きワークロード ID を、保管庫と同じリージョンに作る。
export const BRAVE_WORKLOAD = 'matome-taro-brave';
export const BRAVE_REGION = 'us-west-2';
const ADMIN_BASE = `https://${DOMAIN}/admin/`;

export class IdentityStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: cdk.StackProps) {
    super(scope, id, props);
    new agentcore.CfnWorkloadIdentity(this, 'BraveWorkload', { name: BRAVE_WORKLOAD });
    if (!ADMIN_POOL_ID) return;
    const pool = cognito.UserPool.fromUserPoolId(this, 'AdminPool', ADMIN_POOL_ID);
    // クライアント ID は監視ダッシュボードの Lambda が名前（matome-taro-admin）で引く（東京のスタックへリージョンをまたいで渡せないため）
    const admin = new cognito.UserPoolClient(this, 'AdminClient', {
      userPool: pool,
      userPoolClientName: 'matome-taro-admin',
      generateSecret: false,
      preventUserExistenceErrors: true,
      authFlows: { user: true },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
        callbackUrls: [`${ADMIN_BASE}callback`],
        logoutUrls: [ADMIN_BASE],
      },
      idTokenValidity: cdk.Duration.minutes(60),
      accessTokenValidity: cdk.Duration.minutes(60),
      refreshTokenValidity: cdk.Duration.days(30),
    });
    // 新しいマネージドログインは、クライアントごとに見た目の設定が無いとログイン画面を出さない
    new cognito.CfnManagedLoginBranding(this, 'AdminLoginBranding', {
      userPoolId: ADMIN_POOL_ID,
      clientId: admin.userPoolClientId,
      useCognitoProvidedValues: true,
    });
  }
}
