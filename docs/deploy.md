# デプロイの詳細

基本の手順は[README](../README.md)にあります。ここには、必要に応じて変える設定をまとめています。

この手順は、新しいAWSアカウントで最初から最後まで通した確認をまだしていません。

## 環境変数

| 環境変数 | 内容 | 必須 |
|---|---|---|
| APP_DOMAIN | 公開するドメイン | はい |
| HOSTED_ZONE_ID | Route 53のホストゾーンID | はい |
| AWS_ACCOUNT_ID | デプロイ先のAWSアカウントID | はい |
| DNS_PROFILE | Route 53が別アカウントのときのprofile名 | いいえ |
| CLAUDE_CREDITS | Claude APIのID連携の設定 | いいえ |
| ADMIN_POOL_ID | 監視ダッシュボードのログインに使うCognitoユーザープールのID | いいえ |
| ADMIN_AUTH_DOMAIN | そのユーザープールの認証ドメイン | いいえ |
| ADMIN_EMAIL | 監視ダッシュボードを開ける人のメールアドレス | いいえ |

CLAUDE_CREDITSを設定しない場合、一言コメントはAmazon Bedrockで作ります。書式はinfra/lib/claude-credits.tsにあります。

監視ダッシュボードを使う場合は、ADMINで始まる3つをすべて設定します。

## リージョン

アプリは東京、WAFと証明書はバージニア北部、Brave SearchのAPIキーはオレゴンに置きます。

## connpass API

東京リージョンのSSMパラメータストアに、/matome-taro/connpass-api-keyという名前のSecureStringでAPIキーを登録します。登録しない場合は、Brave Searchでイベントを探します。

## Googleログイン

infra/scripts/domain.pyのauth-cert、auth-alias、google-idpを使います。順番と役割は、ファイルの冒頭に書いてあります。

## 公開前に書き換える場所

| 内容 | ファイル |
|---|---|
| サイトの名前とOGP | web/index.html |
| 規約と連絡先 | web/src/intro.tsx、web/public/terms.html |
| 利用回数の上限 | api/src/limits.ts、infra/lib/edge-stack.ts |

## 開発

```sh
npm test
npm run typecheck
API_ORIGIN=https://<デプロイ済みのドメイン> npm run dev
```
