# アウトプットまとめ太郎

1年間に書いたブログ、登壇、書籍、主催したイベントの数を集めて、1枚の画像にするWebアプリです。1年の振り返りをXに投稿するときに使えます。

https://matome.minoruonda.com で公開しています。無料で、ログインも不要です。

<img src="docs/images/result.png" alt="件数のカード画像と、その下に付く一言コメント" width="480">

## 機能

QiitaなどのIDを入れると、その年の記事や登壇を探して一覧にします。数えるものを選ぶとカード画像ができ、結果ページのURLと一緒にXへ投稿できます。

- 記事や登壇のタイトルを読んで、AIが結果ページに一言コメントを付けます
- 見つからなかった分は、自分で件数を足せます
- 6桁の合言葉かGoogleログインを使うと、スマホで始めた続きをPCで開けます

Qiita、Zenn、note、はてなブログ、Speaker Deck、Docswell、connpassに対応しています。書籍は国立国会図書館サーチで探します。

## アーキテクチャ

![アーキテクチャ図](docs/images/architecture.png)

画面はS3に置き、CloudFrontから配信します。記事や登壇の検索、カード画像の作成、一言コメントの生成は、1つのLambdaで処理します。一言コメントを書くモデルはClaude Sonnet 5.6です。

インフラはAWS CDKで定義し、[cdkd](https://github.com/go-to-k/cdkd)でデプロイします。

## 自分の環境へのデプロイ

Claude CodeなどのAIエージェントに、このリポジトリのURLを渡して「これを自分のAWSにデプロイして」と頼んでください。

自分でコマンドを打つ場合は、Node.jsとuv、AWSの認証情報、Route 53で管理しているドメインを用意します。イベントの検索に使うBrave SearchのAPIキーも必要です。

1. オレゴンリージョンのAgentCore Identityに、Brave SearchのAPIキーをbraveという名前で登録します。
2. 公開するドメインとデプロイ先を環境変数に入れます。

   ```sh
   export APP_DOMAIN=matome.example.com
   export HOSTED_ZONE_ID=<Route 53のホストゾーンID>
   export AWS_ACCOUNT_ID=<AWSアカウントID>
   ```

3. 次のコマンドを順番に実行します。

   ```sh
   npm ci
   npx cdkd bootstrap --region ap-northeast-1
   npx cdkd deploy MatomeEdge MatomeIdentity --full-wait
   uv run --with boto3 python infra/scripts/domain.py cert
   npm run build
   npx cdkd deploy MatomeApp --full-wait
   uv run --with boto3 python infra/scripts/domain.py alias
   ```

ほかの人に公開する前に、アプリ内の規約と連絡先を自分のものに書き換えてください。書き換える場所と、connpass APIやGoogleログインの設定は[デプロイの詳細](docs/deploy.md)にあります。

## その他

connpass APIを使うには、[APIキーの利用申請](https://help.connpass.com/api/)が必要です。ほかの人が使うサービスとして公開する場合は、事前にconnpassの運営に問い合わせて承諾を得てください。条件は[API利用規約](https://help.connpass.com/api/api-term)にあります。

コードのライセンスは[Apache License 2.0](LICENSE)です。キャラクターの絵、OGP画像、アイコンはこのライセンスの対象外なので、再利用しないでください。
