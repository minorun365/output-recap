// 動かす環境ごとに違う値。デプロイのときに環境変数で渡す（一覧は docs/deploy.md「環境変数」）。
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`環境変数 ${name} を設定してください（docs/deploy.md「環境変数」）`);
  return v;
};
export const ACCOUNT = process.env.AWS_ACCOUNT_ID ?? need('CDK_DEFAULT_ACCOUNT');
export const DOMAIN = need('APP_DOMAIN');

// 監視ダッシュボード（/admin/）のログインに使う Cognito ユーザープール（us-west-2）。渡さなければダッシュボードを作らない
export const ADMIN_POOL_ID = process.env.ADMIN_POOL_ID ?? '';
export const ADMIN_AUTH_DOMAIN = ADMIN_POOL_ID ? need('ADMIN_AUTH_DOMAIN') : '';
export const ADMIN_EMAIL = ADMIN_POOL_ID ? need('ADMIN_EMAIL') : '';
