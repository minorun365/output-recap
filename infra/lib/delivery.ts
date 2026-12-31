// 画面のファイルの置き場（S3）と、すべての入口になる CloudFront
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import type { Edge } from './app-stack.js';

type Props = { apiUrl: lambda.FunctionUrl; adminUrl?: lambda.FunctionUrl; edge?: Edge };

export function createDelivery(stack: cdk.Stack, { apiUrl, adminUrl, edge }: Props): cloudfront.Distribution {
  const bucket = new s3.Bucket(stack, 'Web', {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    removalPolicy: cdk.RemovalPolicy.DESTROY,
    autoDeleteObjects: true,
  });
  const security = new cloudfront.ResponseHeadersPolicy(stack, 'Security', {
    securityHeadersBehavior: {
      strictTransportSecurity: {
        accessControlMaxAge: cdk.Duration.days(365),
        includeSubdomains: false,
        override: true,
      },
      contentTypeOptions: { override: true },
      frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
      referrerPolicy: {
        referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
        override: true,
      },
      contentSecurityPolicy: {
        override: true,
        contentSecurityPolicy:
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      },
    },
  });
  const apiOrigin = origins.FunctionUrlOrigin.withOriginAccessControl(apiUrl);
  // Lambda へ渡すのは、送信元の確認と回数の鍵に使うヘッダーだけ。
  // 本文の署名（x-amz-content-sha256）は CloudFront が自分で渡すので、この一覧には書けない
  // X-Matome-Test は通しの検査が送る鍵（api/src/tester.ts）
  const toApi = new cloudfront.OriginRequestPolicy(stack, 'ToApi', {
    // User-Agent は記録で「Xのクローラーか」を見るためだけに渡す（そのものは残さない）。mt_owner は本人の端末の印（監視ダッシュボードが置く）
    headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList(
      'Origin',
      'Content-Type',
      'CloudFront-Viewer-Address',
      'X-Matome-Test',
      'User-Agent',
    ),
    queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.none(),
    cookieBehavior: cloudfront.OriginRequestCookieBehavior.allowList('mt_owner'),
  });
  // 結果のページとカード画像は、Lambda が返す Cache-Control のとおりに CloudFront で持つ
  const fromApi = new cloudfront.CachePolicy(stack, 'FromApi', {
    minTtl: cdk.Duration.seconds(0),
    defaultTtl: cdk.Duration.minutes(5),
    maxTtl: cdk.Duration.days(365),
    enableAcceptEncodingGzip: true,
    enableAcceptEncodingBrotli: true,
  });
  const toAdmin = new cloudfront.OriginRequestPolicy(stack, 'ToAdmin', {
    headerBehavior: cloudfront.OriginRequestHeaderBehavior.none(),
    queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.all(),
    cookieBehavior: cloudfront.OriginRequestCookieBehavior.all(),
  });
  const https = cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS;
  const dynamic: cloudfront.BehaviorOptions = {
    origin: apiOrigin,
    viewerProtocolPolicy: https,
    allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
    cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
    originRequestPolicy: toApi,
    responseHeadersPolicy: security,
  };
  const cached: cloudfront.BehaviorOptions = {
    origin: apiOrigin,
    viewerProtocolPolicy: https,
    allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
    cachePolicy: fromApi,
    originRequestPolicy: toApi,
    responseHeadersPolicy: security,
    compress: true,
  };

  const distribution = new cloudfront.Distribution(stack, 'Distribution', {
    comment: 'matome-taro',
    defaultRootObject: 'index.html',
    defaultBehavior: {
      origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
      viewerProtocolPolicy: https,
      compress: true,
      cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      responseHeadersPolicy: security,
    },
    additionalBehaviors: {
      '/api/card/*': cached,
      '/api/*': dynamic,
      '/r/*': cached,
      '/og/*': cached,
      ...(adminUrl
        ? {
            '/admin*': {
              origin: origins.FunctionUrlOrigin.withOriginAccessControl(adminUrl),
              viewerProtocolPolicy: https,
              allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
              cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
              originRequestPolicy: toAdmin,
              responseHeadersPolicy: security,
            },
          }
        : {}),
    },
    // 403 を画面に差し替える設定は置かない（配信全体に掛かり、API や WAF が返した 403 まで画面の HTML に化けるため）
    httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
    priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
    ...(edge
      ? {
          domainNames: [edge.domain],
          certificate: acm.Certificate.fromCertificateArn(stack, 'Certificate', edge.certificateArn),
          webAclId: edge.webAclArn,
        }
      : {}),
  });

  new s3deploy.BucketDeployment(stack, 'DeployAssets', {
    sources: [s3deploy.Source.asset('dist/web', { exclude: ['index.html'] })],
    destinationBucket: bucket,
    prune: false,
    cacheControl: [s3deploy.CacheControl.fromString('public, max-age=3600')],
  });
  new s3deploy.BucketDeployment(stack, 'DeployIndex', {
    sources: [s3deploy.Source.asset('dist/web', { exclude: ['*', '!index.html'] })],
    destinationBucket: bucket,
    prune: false,
    cacheControl: [s3deploy.CacheControl.fromString('no-cache')],
    distribution,
    distributionPaths: ['/', '/index.html'],
  });
  return distribution;
}
