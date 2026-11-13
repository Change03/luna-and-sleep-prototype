import importlib.util
import json
import pathlib
import re
import sys
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location("luna_deploy_setup", ROOT / "deploy/aws/setup-github-deploy.py")
SETUP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SETUP)


class FakeAws:
    def __init__(self, response=None, account=None, profile=None):
        self.response = response
        self.account = account or SETUP.ACCOUNT
        self.profile = profile or f"arn:aws:iam::{SETUP.ACCOUNT}:instance-profile/{SETUP.INSTANCE_ROLE}"
        self.calls = []

    def get_caller_identity(self):
        self.calls.append("get_caller_identity")
        return {"Account": self.account}

    def describe_instances(self, **kwargs):
        self.calls.append(("describe_instances", kwargs))
        return {"Reservations": [{"Instances": [{"InstanceId": SETUP.INSTANCE, "IamInstanceProfile": {"Arn": self.profile}}]}]}

    def get_instance_profile(self, **kwargs):
        self.calls.append(("get_instance_profile", kwargs))
        return {"InstanceProfile": {"Roles": [{"RoleName": SETUP.INSTANCE_ROLE}]}}

    def __getattr__(self, name):
        def method(**kwargs):
            self.calls.append((name, kwargs))
            return self.response or {}
        return method


class DeploymentSetupTests(unittest.TestCase):
    def test_only_exact_immutable_production_subject_is_trusted(self):
        statements = SETUP.TRUST_POLICY["Statement"]
        self.assertEqual(len(statements), 1)
        statement = statements[0]
        self.assertEqual(statement["Action"], "sts:AssumeRoleWithWebIdentity")
        self.assertEqual(statement["Principal"], {"Federated": SETUP.OIDC_ARN})
        self.assertEqual(statement["Condition"]["StringEquals"], {
            "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
            "token.actions.githubusercontent.com:sub": SETUP.SUBJECT,
        })
        self.assertIn("@1408971358:ref:refs/heads/production", SETUP.SUBJECT)
        self.assertNotIn("*", SETUP.encoded(SETUP.TRUST_POLICY))

    def test_github_only_fixed_document_instance_and_repository(self):
        statements = SETUP.GITHUB_POLICY["Statement"]
        send = next(item for item in statements if item["Action"] == "ssm:SendCommand")
        self.assertEqual(send["Resource"], [SETUP.DOCUMENT_ARN, SETUP.INSTANCE_ARN])
        self.assertNotIn("AWS-RunShellScript", SETUP.encoded(statements))
        broad = [item["Action"] for item in statements if item["Resource"] == "*"]
        self.assertEqual(broad, ["ecr:GetAuthorizationToken", "ssm:GetCommandInvocation"])
        self.assertNotIn("s3:", SETUP.encoded(statements))
        self.assertNotIn("iam:", SETUP.encoded(statements))

    def test_instance_only_gets_image_read_not_push_or_delete(self):
        statements = SETUP.EC2_POLICY["Statement"]
        image = next(item for item in statements if item["Resource"] == SETUP.ECR_ARN)
        self.assertEqual(set(image["Action"]), {
            "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer",
        })
        self.assertNotIn("Delete", SETUP.encoded(statements))
        self.assertNotIn("PutImage", SETUP.encoded(statements))

    def test_lifecycle_cannot_delete_current_or_rollback_tagged_images(self):
        rules = SETUP.LIFECYCLE_POLICY["rules"]
        self.assertEqual(len(rules), 1)
        self.assertEqual(rules[0]["selection"], {
            "tagStatus": "untagged", "countType": "sinceImagePushed", "countUnit": "days", "countNumber": 2,
        })
        self.assertEqual(rules[0]["action"], {"type": "expire"})
        self.assertNotIn("imageCountMoreThan", SETUP.encoded(SETUP.LIFECYCLE_POLICY))

    def test_wrong_account_stops_before_reading_or_mutating_instance(self):
        aws = FakeAws(account="000000000000")
        with self.assertRaisesRegex(RuntimeError, "Idea Launchpad"):
            SETUP.verify_target({name: aws for name in ("sts", "ec2", "iam")})
        self.assertEqual(aws.calls, ["get_caller_identity"])

    def test_wrong_profile_stops_before_iam_changes(self):
        aws = FakeAws(profile="arn:aws:iam::879512791764:instance-profile/another-app")
        with self.assertRaisesRegex(RuntimeError, "IAM 프로필"):
            SETUP.verify_target({name: aws for name in ("sts", "ec2", "iam")})
        self.assertEqual(len(aws.calls), 2)

    def test_untagged_existing_resources_are_not_overwritten(self):
        with self.assertRaisesRegex(RuntimeError, "덮어쓰지"):
            SETUP.require_owned("ECR", {})
        SETUP.require_owned("ECR", dict(SETUP.TAGS))

    def test_ssm_parameters_cannot_be_shell_commands(self):
        for key, safe, unsafe in (
            ("Revision", "a" * 40, "a" * 40 + "; rm -rf /"),
            ("ImageDigest", "sha256:" + "b" * 64, "$(whoami)"),
        ):
            parameter = SETUP.SSM_DOCUMENT["parameters"][key]
            self.assertEqual(parameter["interpolationType"], "ENV_VAR")
            self.assertIsNotNone(re.fullmatch(parameter["allowedPattern"], safe))
            self.assertIsNone(re.fullmatch(parameter["allowedPattern"], unsafe))
        commands = SETUP.SSM_DOCUMENT["mainSteps"][0]["inputs"]["runCommand"]
        self.assertEqual(commands[-1], 'exec /usr/local/sbin/luna-deploy "$SSM_Revision" "$SSM_ImageDigest"')
        self.assertNotIn("{{", "\n".join(commands))
        self.assertEqual(SETUP.SSM_DOCUMENT["mainSteps"][0]["inputs"]["timeoutSeconds"], "1200")

    def test_apply_adds_deploy_resources_without_touching_data(self):
        aws = FakeAws()
        clients = {name: aws for name in ("sts", "ec2", "iam", "ecr", "ssm")}
        SETUP.apply(clients, {"oidc": None, "role": None, "repository": None, "document": None})
        methods = [item[0] for item in aws.calls if isinstance(item, tuple)]
        self.assertIn("create_open_id_connect_provider", methods)
        self.assertIn("create_document", methods)
        self.assertNotIn("send_command", methods)
        self.assertNotIn("delete_role_policy", methods)
        self.assertNotIn("detach_role_policy", methods)
        put_policies = [
            item[1] for item in aws.calls if isinstance(item, tuple) and item[0] == "put_role_policy"
        ]
        self.assertEqual({item["PolicyName"] for item in put_policies}, {SETUP.GITHUB_POLICY_NAME, SETUP.EC2_POLICY_NAME})
        provider = next(item[1] for item in aws.calls if isinstance(item, tuple) and item[0] == "create_open_id_connect_provider")
        self.assertNotIn("ThumbprintList", provider)

    def test_reviewable_document_matches_embedded_document(self):
        source = ROOT / "deploy/aws/ssm-deploy-document.json"
        self.assertEqual(json.loads(source.read_text(encoding="utf-8")), SETUP.SSM_DOCUMENT)


if __name__ == "__main__":
    unittest.main()
