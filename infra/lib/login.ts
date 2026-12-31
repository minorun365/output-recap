import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import type { Edge } from './app-stack.js';

// Google ログイン：続きを Google アカウントにひも付けて預けるためだけに使う。
// 受け取るのは Google が付ける利用者の番号（sub）だけで、メールアドレスも名前も求めない。
// 利用者の番号で預けた続きを引くので、作り直すと全員の続きが引けなくなる。消さない設定にする
export function createLogin(
  stack: cdk.Stack,
  siteUrl: string,
  edge?: Edge,
): { domain: string; clientId: string } | undefined {
  if (!edge?.authDomain || !edge.authCertificateArn) return undefined;
  const pool = new cognito.UserPool(stack, 'Users', {
    userPoolName: 'matome-taro',
    selfSignUpEnabled: false,
    signInAliases: { username: true },
    mfa: cognito.Mfa.OFF,
    accountRecovery: cognito.AccountRecovery.NONE,
    // 月1万人まで無料の Lite。Google へ回すだけで、Cognito のログイン画面もパスキーも使わない
    featurePlan: cognito.FeaturePlan.LITE,
    deletionProtection: true,
    removalPolicy: cdk.RemovalPolicy.RETAIN,
  });
  // Google の画面に自分のドメインを出すため、Cognito の既定のドメインではなく自分のドメインを使う
  pool.addDomain('AuthDomain', {
    customDomain: {
      domainName: edge.authDomain,
      certificate: acm.Certificate.fromCertificateArn(stack, 'AuthCertificate', edge.authCertificateArn),
    },
  });
  // Google の登録は domain.py の google-idp（シークレットを合成結果に残さないため）。登録が済んでからクライアントを作る
  if (!edge.googleClientId) return undefined;
  const client = pool.addClient('Web', {
    userPoolClientName: 'web',
    generateSecret: false,
    preventUserExistenceErrors: true,
    supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.GOOGLE],
    oAuth: {
      flows: { authorizationCodeGrant: true },
      scopes: [cognito.OAuthScope.OPENID],
      callbackUrls: [`${siteUrl}/`, 'http://localhost:5173/'],
    },
    idTokenValidity: cdk.Duration.minutes(5),
    accessTokenValidity: cdk.Duration.minutes(5),
    refreshTokenValidity: cdk.Duration.hours(1),
  });
  return { domain: edge.authDomain, clientId: client.userPoolClientId };
}
