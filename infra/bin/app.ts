#!/usr/bin/env node
import * as fs from 'node:fs';
import * as cdk from 'aws-cdk-lib';
import { AppStack, type Edge } from '../lib/app-stack.js';
import { ACCOUNT as account, DOMAIN } from '../lib/config.js';
import { EdgeStack } from '../lib/edge-stack.js';
import { IdentityStack, BRAVE_REGION } from '../lib/identity-stack.js';

const app = new cdk.App();
cdk.Tags.of(app).add('Project', 'matome-taro');

// CloudFront の WAF はバージニア北部にしか置けない
new EdgeStack(app, 'MatomeEdge', { env: { account, region: 'us-east-1' }, origins: [`https://${DOMAIN}`] });
new IdentityStack(app, 'MatomeIdentity', { env: { account, region: BRAVE_REGION } });

// WAF と証明書は us-east-1 にあり、cdkd はリージョンをまたぐ参照を持てないので、
// infra/scripts/domain.py が ARN を infra/.edge.json に書き、ここで読む（無ければ WAF・独自ドメインなしで配る）
const edgeFile = new URL('../.edge.json', import.meta.url);
const edge: Edge | undefined = fs.existsSync(edgeFile) ? JSON.parse(fs.readFileSync(edgeFile, 'utf-8')) : undefined;
new AppStack(app, 'MatomeApp', { env: { account, region: 'ap-northeast-1' }, edge, siteUrl: `https://${DOMAIN}` });
