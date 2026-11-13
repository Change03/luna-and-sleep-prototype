import argparse
import json
import sys
import time


ACCOUNT = "879512791764"
REGION = "ap-northeast-2"
INSTANCE = "i-01ea0c2aca94e8ab0"
INSTANCE_ROLE = "lunaandsleep-ec2-role"
DEPLOY_ROLE = "lunaandsleep-github-deploy"
REPOSITORY = "luna-and-sleep"
DOCUMENT = "LunaAndSleep-Deploy"
OIDC_URL = "https://token.actions.githubusercontent.com"
OIDC_ARN = f"arn:aws:iam::{ACCOUNT}:oidc-provider/token.actions.githubusercontent.com"
SUBJECT = "repo:Change03@256300046/luna-and-sleep-prototype@1408971358:ref:refs/heads/production"
ECR_ARN = f"arn:aws:ecr:{REGION}:{ACCOUNT}:repository/{REPOSITORY}"
INSTANCE_ARN = f"arn:aws:ec2:{REGION}:{ACCOUNT}:instance/{INSTANCE}"
DOCUMENT_ARN = f"arn:aws:ssm:{REGION}:{ACCOUNT}:document/{DOCUMENT}"
TAGS = {"Project": "luna-and-sleep", "ManagedBy": "luna-github-deploy-setup"}
SSM_POLICY_ARN = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
EC2_POLICY_NAME = "LunaAndSleepDeploymentImageRead"
GITHUB_POLICY_NAME = "LunaAndSleepProductionDeploy"


def policy(statements):
    return {"Version": "2012-10-17", "Statement": statements}


TRUST_POLICY = policy([{
    "Effect": "Allow",
    "Principal": {"Federated": OIDC_ARN},
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {"StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
        "token.actions.githubusercontent.com:sub": SUBJECT,
    }},
}])

GITHUB_POLICY = policy([
    {"Sid": "RegistryLogin", "Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*"},
    {"Sid": "OnlyShopImages", "Effect": "Allow", "Action": [
        "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:DescribeImages", "ecr:BatchGetImage",
        "ecr:GetDownloadUrlForLayer",
    ], "Resource": ECR_ARN},
    {"Sid": "OnlyFixedDeployment", "Effect": "Allow", "Action": "ssm:SendCommand",
     "Resource": [DOCUMENT_ARN, INSTANCE_ARN]},
    {"Sid": "ReadCommandResult", "Effect": "Allow", "Action": "ssm:GetCommandInvocation", "Resource": "*"},
])

EC2_POLICY = policy([
    {"Sid": "RegistryLogin", "Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*"},
    {"Sid": "OnlyShopImages", "Effect": "Allow", "Action": [
        "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer",
    ], "Resource": ECR_ARN},
])

LIFECYCLE_POLICY = {"rules": [
    {"rulePriority": 1, "description": "Remove untagged build layers after two days",
     "selection": {"tagStatus": "untagged", "countType": "sinceImagePushed", "countUnit": "days", "countNumber": 2},
     "action": {"type": "expire"}},
    {"rulePriority": 2, "description": "Keep ten tagged deployment images",
     "selection": {"tagStatus": "tagged", "tagPatternList": ["*"], "countType": "imageCountMoreThan", "countNumber": 10},
     "action": {"type": "expire"}},
]}

SSM_DOCUMENT = {
    "schemaVersion": "2.2",
    "description": "Deploy a verified Luna and Sleep image without replacing its database or media.",
    "parameters": {
        "Revision": {"type": "String", "description": "Exact tested Git commit",
                     "allowedPattern": "^[a-f0-9]{40}$", "interpolationType": "ENV_VAR"},
        "ImageDigest": {"type": "String", "description": "Immutable ECR digest",
                        "allowedPattern": "^sha256:[a-f0-9]{64}$", "interpolationType": "ENV_VAR"},
    },
    "mainSteps": [{
        "action": "aws:runShellScript", "name": "deployVerifiedImage",
        "precondition": {"StringEquals": ["platformType", "Linux"]},
        "inputs": {"timeoutSeconds": "1200", "runCommand": [
            "set -eu",
            ': "${SSM_Revision:?SSM Agent 3.3.2746.0 or later is required}"',
            ': "${SSM_ImageDigest:?SSM Agent 3.3.2746.0 or later is required}"',
            'exec /usr/local/sbin/luna-deploy "$SSM_Revision" "$SSM_ImageDigest"',
        ]},
    }],
}


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def aws_error_code(error):
    return getattr(error, "response", {}).get("Error", {}).get("Code")


def optional(call, missing_codes, **kwargs):
    try:
        return call(**kwargs)
    except Exception as error:
        if aws_error_code(error) in missing_codes:
            return None
        raise


def tag_map(values):
    return {tag.get("Key", tag.get("key")): tag.get("Value", tag.get("value")) for tag in values}


def require_owned(resource, tags):
    if any(tags.get(key) != value for key, value in TAGS.items()):
        raise RuntimeError(f"{resource}: 같은 이름의 기존 자원이 이 도구의 관리 대상이 아닙니다. 덮어쓰지 않고 중단합니다.")


def verify_target(clients):
    account = clients["sts"].get_caller_identity()["Account"]
    if account != ACCOUNT:
        raise RuntimeError(f"현재 계정은 {account}입니다. Idea Launchpad 계정 {ACCOUNT}로 전환한 뒤 다시 실행해 주세요.")
    reservations = clients["ec2"].describe_instances(InstanceIds=[INSTANCE])["Reservations"]
    instances = [item for reservation in reservations for item in reservation["Instances"]]
    if len(instances) != 1 or instances[0]["InstanceId"] != INSTANCE:
        raise RuntimeError("대상 EC2를 정확히 확인하지 못했습니다.")
    instance = instances[0]
    expected_profile = f"arn:aws:iam::{ACCOUNT}:instance-profile/{INSTANCE_ROLE}"
    if instance.get("IamInstanceProfile", {}).get("Arn") != expected_profile:
        raise RuntimeError("EC2에 연결된 IAM 프로필이 예상과 다릅니다. 권한을 변경하지 않습니다.")
    profile = clients["iam"].get_instance_profile(InstanceProfileName=INSTANCE_ROLE)["InstanceProfile"]
    if [role["RoleName"] for role in profile["Roles"]] != [INSTANCE_ROLE]:
        raise RuntimeError("인스턴스 프로필의 실제 역할이 예상과 다릅니다. 권한을 변경하지 않습니다.")
    return instance


def inspect(clients):
    verify_target(clients)
    iam, ecr, ssm = clients["iam"], clients["ecr"], clients["ssm"]
    oidc = optional(iam.get_open_id_connect_provider, {"NoSuchEntity"}, OpenIDConnectProviderArn=OIDC_ARN)
    if oidc and (oidc["Url"].removeprefix("https://") != OIDC_URL.removeprefix("https://")
                 or "sts.amazonaws.com" not in oidc.get("ClientIDList", [])):
        raise RuntimeError("기존 GitHub OIDC 제공자의 주소 또는 수신 대상이 다릅니다. 기존 설정을 덮어쓰지 않습니다.")
    role_response = optional(iam.get_role, {"NoSuchEntity"}, RoleName=DEPLOY_ROLE)
    role = role_response["Role"] if role_response else None
    if role:
        require_owned("GitHub 배포 역할", tag_map(iam.list_role_tags(RoleName=DEPLOY_ROLE)["Tags"]))
        attached = [item for page in iam.get_paginator("list_attached_role_policies").paginate(RoleName=DEPLOY_ROLE)
                    for item in page["AttachedPolicies"]]
        inline_names = [name for page in iam.get_paginator("list_role_policies").paginate(RoleName=DEPLOY_ROLE)
                        for name in page["PolicyNames"]]
        if attached or any(name != GITHUB_POLICY_NAME for name in inline_names):
            raise RuntimeError("GitHub 배포 역할에 예상하지 않은 추가 권한이 있습니다. 검토 없이 유지하거나 제거하지 않습니다.")
    repository_response = optional(ecr.describe_repositories, {"RepositoryNotFoundException"}, repositoryNames=[REPOSITORY])
    repository = repository_response["repositories"][0] if repository_response else None
    if repository:
        require_owned("ECR 저장소", tag_map(ecr.list_tags_for_resource(resourceArn=ECR_ARN)["tags"]))
        if repository.get("encryptionConfiguration", {}).get("encryptionType") != "AES256":
            raise RuntimeError("기존 ECR 암호화 구성이 다릅니다. 저장소를 재생성하지 않습니다.")
    document_response = optional(ssm.describe_document, {"InvalidDocument"}, Name=DOCUMENT)
    document = document_response["Document"] if document_response else None
    if document:
        require_owned("SSM 배포 문서", tag_map(ssm.list_tags_for_resource(ResourceType="Document", ResourceId=DOCUMENT)["TagList"]))
        if document.get("Owner") != ACCOUNT or document.get("DocumentType") != "Command":
            raise RuntimeError("SSM 문서 소유자 또는 종류가 예상과 다릅니다.")
    existing_ec2_policy = optional(iam.get_role_policy, {"NoSuchEntity"}, RoleName=INSTANCE_ROLE, PolicyName=EC2_POLICY_NAME)
    if existing_ec2_policy and existing_ec2_policy["PolicyDocument"] != EC2_POLICY:
        raise RuntimeError("같은 이름의 EC2 이미지 조회 정책이 다른 권한을 갖고 있습니다. 기존 정책을 덮어쓰지 않습니다.")
    return {"oidc": oidc, "role": role, "repository": repository, "document": document}


def apply(clients, current):
    verify_target(clients)
    iam, ecr, ssm = clients["iam"], clients["ecr"], clients["ssm"]
    tags = [{"Key": key, "Value": value} for key, value in TAGS.items()]
    if not current["oidc"]:
        iam.create_open_id_connect_provider(Url=OIDC_URL, ClientIDList=["sts.amazonaws.com"], Tags=tags)
    if not current["role"]:
        iam.create_role(RoleName=DEPLOY_ROLE, AssumeRolePolicyDocument=encoded(TRUST_POLICY),
                        MaxSessionDuration=3600, Description="Luna and Sleep production GitHub Actions only", Tags=tags)
    else:
        iam.update_assume_role_policy(RoleName=DEPLOY_ROLE, PolicyDocument=encoded(TRUST_POLICY))
    iam.put_role_policy(RoleName=DEPLOY_ROLE, PolicyName=GITHUB_POLICY_NAME, PolicyDocument=encoded(GITHUB_POLICY))
    iam.attach_role_policy(RoleName=INSTANCE_ROLE, PolicyArn=SSM_POLICY_ARN)
    iam.put_role_policy(RoleName=INSTANCE_ROLE, PolicyName=EC2_POLICY_NAME, PolicyDocument=encoded(EC2_POLICY))
    if not current["repository"]:
        ecr.create_repository(repositoryName=REPOSITORY, imageTagMutability="IMMUTABLE",
                              imageScanningConfiguration={"scanOnPush": True},
                              encryptionConfiguration={"encryptionType": "AES256"},
                              tags=[{"Key": key, "Value": value} for key, value in TAGS.items()])
    else:
        ecr.put_image_tag_mutability(repositoryName=REPOSITORY, imageTagMutability="IMMUTABLE")
        ecr.put_image_scanning_configuration(repositoryName=REPOSITORY, imageScanningConfiguration={"scanOnPush": True})
    ecr.put_lifecycle_policy(repositoryName=REPOSITORY, lifecyclePolicyText=encoded(LIFECYCLE_POLICY))
    if not current["document"]:
        ssm.create_document(Name=DOCUMENT, Content=encoded(SSM_DOCUMENT), DocumentType="Command",
                            DocumentFormat="JSON", Tags=tags)
    else:
        content = json.loads(ssm.get_document(Name=DOCUMENT, DocumentVersion="$LATEST", DocumentFormat="JSON")["Content"])
        if content != SSM_DOCUMENT:
            response = ssm.update_document(Name=DOCUMENT, Content=encoded(SSM_DOCUMENT),
                                           DocumentVersion="$LATEST", DocumentFormat="JSON")
            version = response["DocumentDescription"]["DocumentVersion"]
        else:
            version = current["document"]["LatestVersion"]
        ssm.update_document_default_version(Name=DOCUMENT, DocumentVersion=version)


def readiness(clients):
    current = inspect(clients)
    iam, ecr, ssm = clients["iam"], clients["ecr"], clients["ssm"]
    missing = [name for name, value in current.items() if value is None]
    if current["role"]:
        if current["role"]["AssumeRolePolicyDocument"] != TRUST_POLICY:
            missing.append("GitHub production 신뢰 조건")
        permissions = optional(iam.get_role_policy, {"NoSuchEntity"}, RoleName=DEPLOY_ROLE, PolicyName=GITHUB_POLICY_NAME)
        if not permissions or permissions["PolicyDocument"] != GITHUB_POLICY:
            missing.append("GitHub 배포 권한")
    image_policy = optional(iam.get_role_policy, {"NoSuchEntity"}, RoleName=INSTANCE_ROLE, PolicyName=EC2_POLICY_NAME)
    if not image_policy or image_policy["PolicyDocument"] != EC2_POLICY:
        missing.append("EC2 이미지 조회 권한")
    attached = set()
    for page in iam.get_paginator("list_attached_role_policies").paginate(RoleName=INSTANCE_ROLE):
        attached.update(item["PolicyArn"] for item in page["AttachedPolicies"])
    if SSM_POLICY_ARN not in attached:
        missing.append("EC2 Systems Manager 권한")
    if current["repository"]:
        repository = current["repository"]
        if repository.get("imageTagMutability") != "IMMUTABLE":
            missing.append("ECR 태그 변경 방지")
        if not repository.get("imageScanningConfiguration", {}).get("scanOnPush"):
            missing.append("ECR 업로드 검사")
        lifecycle = optional(ecr.get_lifecycle_policy, {"LifecyclePolicyNotFoundException"}, repositoryName=REPOSITORY)
        if not lifecycle or json.loads(lifecycle["lifecyclePolicyText"]) != LIFECYCLE_POLICY:
            missing.append("ECR 보관 기간")
    if current["document"]:
        document = json.loads(ssm.get_document(Name=DOCUMENT, DocumentVersion="$DEFAULT", DocumentFormat="JSON")["Content"])
        if document != SSM_DOCUMENT:
            missing.append("고정 SSM 배포 명령")
    nodes = ssm.describe_instance_information(Filters=[{"Key": "InstanceIds", "Values": [INSTANCE]}])["InstanceInformationList"]
    online = len(nodes) == 1 and nodes[0].get("PingStatus") == "Online"
    agent = nodes[0].get("AgentVersion", "") if nodes else ""
    agent_parts = tuple(int(part) for part in agent.split(".")) if agent and all(part.isdigit() for part in agent.split(".")) else ()
    if not online:
        missing.append("EC2 Systems Manager 온라인 연결")
    if agent_parts < (3, 3, 2746, 0):
        missing.append("SSM Agent 3.3.2746.0 이상")
    return {"ready": not missing, "missing": missing, "ssmOnline": online, "ssmAgentVersion": agent}


def main(argv=None):
    parser = argparse.ArgumentParser(description="루나앤슬립 GitHub 자동 배포 AWS 연결. 기본은 조회만 합니다.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="계정과 대상을 확인한 뒤 배포 전용 자원과 권한 구성")
    mode.add_argument("--check", action="store_true", help="설정 및 SSM 온라인 상태를 조회하고 미완료면 실패 반환")
    parser.add_argument("--wait-seconds", type=int, default=0, help="--apply/--check 완료 후 SSM 연결 대기(최대 120초)")
    args = parser.parse_args(argv)
    if args.wait_seconds < 0 or args.wait_seconds > 120:
        parser.error("대기 시간은 0~120초입니다.")
    try:
        import boto3
        session = boto3.Session(region_name=REGION)
        clients = {name: session.client(name) for name in ("sts", "ec2", "iam", "ecr", "ssm")}
        current = inspect(clients)
        print(f"대상 확인: 계정 {ACCOUNT}, 서울, EC2 {INSTANCE}")
        print("GitHub production 브랜치만 배포 권한을 받습니다. AWS 비밀키는 생성하지 않습니다.")
        print("구성: 전용 ECR(최근 태그 10개 보관), GitHub OIDC 역할, EC2 이미지 조회/SSM 권한, 고정 배포 문서")
        print("S3 사진·DB·상품·운영 환경설정은 변경하지 않습니다.")
        if not args.apply and not args.check:
            print(json.dumps({name: "존재" if value else "생성 예정" for name, value in current.items()}, ensure_ascii=False))
            print("위 대상이 맞으면 같은 명령에 --apply를 추가하세요.")
            return 0
        if args.apply:
            apply(clients, current)
            print("배포용 자원 구성을 완료했습니다. 실제 앱 배포는 아직 실행하지 않았습니다.")
        deadline = time.monotonic() + args.wait_seconds
        while True:
            result = readiness(clients)
            if result["ready"] or time.monotonic() >= deadline:
                break
            time.sleep(min(10, max(0, deadline - time.monotonic())))
        print(json.dumps(result, ensure_ascii=False))
        if result["ready"]:
            print(f"연결 준비 완료. 배포 역할: arn:aws:iam::{ACCOUNT}:role/{DEPLOY_ROLE}")
            return 0
        print("아직 연결 준비가 완료되지 않았습니다. IAM 권한 전파/SSM 연결 후 --check로 다시 확인하세요.")
        return 2
    except ImportError:
        print("boto3가 필요합니다. AWS CloudShell의 Python으로 실행해 주세요.", file=sys.stderr)
        return 1
    except Exception as error:
        print(f"설정을 중단했습니다: {aws_error_code(error) or str(error)}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
