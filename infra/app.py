#!/usr/bin/env python3
"""CloudMerge verifier: HTTP API -> Lambda (replays action logs with the shared engine) -> DynamoDB leaderboard."""
import logging
import os

from aws_cdk import App, CfnOutput, Duration, RemovalPolicy, Stack
from aws_cdk import aws_apigatewayv2 as apigw
from aws_cdk import aws_apigatewayv2_integrations as integrations
from aws_cdk import aws_dynamodb as ddb
from aws_cdk import aws_lambda as lam
from constructs import Construct
from dotenv import load_dotenv

load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class CloudMergeStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        table = ddb.Table(
            self, "Runs",
            partition_key=ddb.Attribute(name="pk", type=ddb.AttributeType.STRING),  # "<seed>#<mode>"
            sort_key=ddb.Attribute(name="sk", type=ddb.AttributeType.STRING),       # "<inverted score>#<runId>"
            billing_mode=ddb.BillingMode.PAY_PER_REQUEST,
            removal_policy=RemovalPolicy.DESTROY,
        )

        verifier = lam.Function(
            self, "Verifier",
            runtime=lam.Runtime.NODEJS_22_X,
            handler="index.handler",
            code=lam.Code.from_asset(os.path.join(os.path.dirname(__file__), "..", "lambda")),
            memory_size=512,
            timeout=Duration.seconds(15),
            environment={"TABLE_NAME": table.table_name},
        )
        table.grant_read_write_data(verifier)

        api = apigw.HttpApi(
            self, "Api",
            cors_preflight=apigw.CorsPreflightOptions(
                allow_origins=[os.getenv("CLOUDMERGE_ALLOWED_ORIGIN", "*")],
                allow_methods=[apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.OPTIONS],
                allow_headers=["Content-Type"],
            ),
        )
        integration = integrations.HttpLambdaIntegration("VerifierIntegration", verifier)
        api.add_routes(path="/runs", methods=[apigw.HttpMethod.POST], integration=integration)
        api.add_routes(path="/leaderboard", methods=[apigw.HttpMethod.GET], integration=integration)

        CfnOutput(self, "ApiUrl", value=api.url or "", description="Pass to the game as ?api=<url without trailing slash>")
        logger.info("Synthesized CloudMergeStack")


app = App()
CloudMergeStack(app, "CloudMerge", env={"region": os.getenv("CDK_DEFAULT_REGION", "ap-southeast-1")})
app.synth()
