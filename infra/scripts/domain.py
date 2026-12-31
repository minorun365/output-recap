"""独自ドメインの証明書と DNS をそろえる（何度流しても同じ状態になる）。

証明書は us-east-1 に要り、Route 53 は別のアカウントにあってもよいよう、CDK ではなくここで API を直接呼ぶ。
環境変数 APP_DOMAIN と HOSTED_ZONE_ID が要る。Route 53 が別のアカウントなら、DNS_PROFILE に AWS の profile 名を入れる。

  uv run --with boto3 python infra/scripts/domain.py cert    # 証明書を取り、検証の CNAME を入れ、infra/.edge.json を書く
  uv run --with boto3 python infra/scripts/domain.py alias   # MatomeApp のデプロイ後、ドメインを CloudFront へ向ける
  uv run --with boto3 python infra/scripts/domain.py auth-cert   # ログイン用のドメインの証明書を取り、.edge.json に足す
  uv run --with boto3 python infra/scripts/domain.py auth-alias  # Cognito のドメインができたあと、DNS を向ける
  uv run --with boto3 python infra/scripts/domain.py google-idp  # Cognito に Google を登録する（シークレットは SSM から読む）

.edge.json には WAF の ARN（MatomeEdge が SSM に置く）と、ログや回数の鍵のハッシュに混ぜる値も入れる。
"""

import json
import os
import secrets
import sys
import time
from pathlib import Path

import boto3

DOMAIN = os.environ["APP_DOMAIN"]
ZONE_ID = os.environ["HOSTED_ZONE_ID"]
CLOUDFRONT_ZONE_ID = "Z2FDTNDATAQYW2"  # CloudFront の別名レコードの固定値
WEB_ACL_PARAM = "/matome-taro/edge/web-acl-arn"
EDGE_FILE = Path(__file__).resolve().parent.parent / ".edge.json"

app = boto3.Session()
acm = app.client("acm", region_name="us-east-1")
route53 = boto3.Session(profile_name=os.environ.get("DNS_PROFILE")).client("route53")


def upsert(name, rtype, **record):
    route53.change_resource_record_sets(HostedZoneId=ZONE_ID, ChangeBatch={"Changes": [{
        "Action": "UPSERT", "ResourceRecordSet": {"Name": name, "Type": rtype, **record}}]})


def find_cert(domain=DOMAIN):
    for page in acm.get_paginator("list_certificates").paginate(CertificateStatuses=["PENDING_VALIDATION", "ISSUED"]):
        for c in page["CertificateSummaryList"]:
            if c["DomainName"] == domain:
                return c["CertificateArn"]
    return None


def issue(domain):
    arn = find_cert(domain)
    if not arn:
        arn = acm.request_certificate(DomainName=domain, ValidationMethod="DNS",
                                      Tags=[{"Key": "Project", "Value": "matome-taro"}])["CertificateArn"]
        print("requested", arn)
    # 検証用の CNAME は発行の直後には出てこないことがある
    for _ in range(30):
        desc = acm.describe_certificate(CertificateArn=arn)["Certificate"]
        rr = (desc.get("DomainValidationOptions") or [{}])[0].get("ResourceRecord")
        if rr:
            break
        time.sleep(2)
    else:
        raise SystemExit("検証の CNAME が出てこない")
    if desc["Status"] != "ISSUED":
        upsert(rr["Name"], "CNAME", TTL=300, ResourceRecords=[{"Value": rr["Value"]}])
        print("validation CNAME", rr["Name"])
        acm.get_waiter("certificate_validated").wait(CertificateArn=arn, WaiterConfig={"Delay": 15, "MaxAttempts": 60})
    print("certificate ISSUED", arn)
    return arn


def cert():
    arn = issue(DOMAIN)
    web_acl = app.client("ssm", region_name="us-east-1").get_parameter(Name=WEB_ACL_PARAM)["Parameter"]["Value"]
    old = json.loads(EDGE_FILE.read_text()) if EDGE_FILE.exists() else {}
    out = {**old, "domain": DOMAIN, "certificateArn": arn, "webAclArn": web_acl, "salt": old.get("salt") or secrets.token_urlsafe(24)}
    EDGE_FILE.write_text(json.dumps(out, indent=2) + "\n")
    print(json.dumps({**out, "salt": "(伏せる)"}, indent=2))


def alias():
    cf = app.client("cloudfront")
    dist = None
    for page in cf.get_paginator("list_distributions").paginate():
        for d in page.get("DistributionList", {}).get("Items", []):
            if DOMAIN in (d.get("Aliases", {}).get("Items") or []):
                dist = d
    if not dist:
        raise SystemExit(f"{DOMAIN} を別名に持つ CloudFront が無い。先に MatomeApp をデプロイする")
    # 別アカウントの CloudFront でも、別名レコードは CloudFront の固定のゾーン ID で向けられる
    target = {"HostedZoneId": CLOUDFRONT_ZONE_ID, "DNSName": dist["DomainName"], "EvaluateTargetHealth": False}
    for rtype in ("A", "AAAA"):
        upsert(DOMAIN, rtype, AliasTarget=target)
    print("alias", DOMAIN, "->", dist["DomainName"], dist["Id"])


# ---- Google ログイン（Cognito）。Google の画面に出る移動先を自分のドメインにするため、Cognito に独自ドメインを付ける
AUTH_DOMAIN = f"auth.{DOMAIN}"
GOOGLE_SECRET_PARAM = "/matome-taro/google-client-secret"
REGION = "ap-northeast-1"


def edge_update(**kv):
    old = json.loads(EDGE_FILE.read_text())
    EDGE_FILE.write_text(json.dumps({**old, **kv}, indent=2) + "\n")


def auth_cert():
    edge_update(authDomain=AUTH_DOMAIN, authCertificateArn=issue(AUTH_DOMAIN))


def auth_alias():
    idp = app.client("cognito-idp", region_name=REGION)
    d = idp.describe_user_pool_domain(Domain=AUTH_DOMAIN)["DomainDescription"]
    if not d.get("CloudFrontDistribution"):
        raise SystemExit(f"{AUTH_DOMAIN} が Cognito にまだ無い。先に MatomeApp をデプロイする")
    target = {"HostedZoneId": CLOUDFRONT_ZONE_ID, "DNSName": d["CloudFrontDistribution"], "EvaluateTargetHealth": False}
    for rtype in ("A", "AAAA"):
        upsert(AUTH_DOMAIN, rtype, AliasTarget=target)
    print("alias", AUTH_DOMAIN, "->", d["CloudFrontDistribution"], d.get("Status"))


def google_idp(client_id):
    """Google を Cognito に登録する。CDK で書くとシークレットが合成結果に平文で残るので、ここで SSM から読んで渡す。
    Google へ求めるのは openid だけ（メールアドレスも名前も受け取らない）。"""
    idp = app.client("cognito-idp", region_name=REGION)
    pool = next(p["Id"] for page in idp.get_paginator("list_user_pools").paginate(MaxResults=60) for p in page["UserPools"] if p["Name"] == "matome-taro")
    secret = app.client("ssm", region_name=REGION).get_parameter(Name=GOOGLE_SECRET_PARAM, WithDecryption=True)["Parameter"]["Value"]
    details = {"client_id": client_id, "client_secret": secret, "authorize_scopes": "openid"}
    mapping = {"username": "sub"}
    try:
        idp.describe_identity_provider(UserPoolId=pool, ProviderName="Google")
        idp.update_identity_provider(UserPoolId=pool, ProviderName="Google", ProviderDetails=details, AttributeMapping=mapping)
        print("updated Google IdP", pool)
    except idp.exceptions.ResourceNotFoundException:
        idp.create_identity_provider(UserPoolId=pool, ProviderName="Google", ProviderType="Google", ProviderDetails=details, AttributeMapping=mapping)
        print("created Google IdP", pool)
    edge_update(googleClientId=client_id)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "cert"
    if cmd == "google-idp":
        google_idp(sys.argv[2])
    else:
        {"cert": cert, "alias": alias, "auth-cert": auth_cert, "auth-alias": auth_alias}[cmd]()
