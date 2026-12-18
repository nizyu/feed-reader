# feed-reader のTerraformモジュール

## 概要

非公開S3にPWAと生成済みRSSを置き、CloudFrontから配信します。CloudFrontにはOrigin Access Controlを設定し、S3の `private/` 配下にある購読元URLやAI設定への読み取りを拒否します。閲覧時のLambda@Edgeと独自ドメイン用のACM証明書は呼び出し元から指定できます。

EventBridge Schedulerは収集Lambdaを毎時起動し、取得したフィードをS3に保存します。AIダイジェストを有効にすると、別のLambdaが1日2回、収集済みの記事をBedrockに渡して推薦RSSを生成します。収集・推薦用のLambdaとSchedulerには、それぞれの処理に必要なIAMロールを付与し、LambdaのログはCloudWatch Logsに保存します。

呼び出し例と実行手順は[AWSのデプロイ手順](../docs/deployment.md)を参照してください。モジュールを変更したら、リポジトリのルートで `terraform-docs infra` を実行すると以下の一覧が更新されます。生成には v0.25.1 を使用しています。

<!-- BEGIN_TF_DOCS -->
## Requirements

| Name | Version |
| ---- | ------- |
| <a name="requirement_terraform"></a> [terraform](#requirement\_terraform) | >= 1.5 |
| <a name="requirement_archive"></a> [archive](#requirement\_archive) | ~> 2.7 |
| <a name="requirement_aws"></a> [aws](#requirement\_aws) | ~> 6.0 |

## Providers

| Name | Version |
| ---- | ------- |
| <a name="provider_archive"></a> [archive](#provider\_archive) | 2.8.1 |
| <a name="provider_aws"></a> [aws](#provider\_aws) | 6.75.0 |
| <a name="provider_terraform"></a> [terraform](#provider\_terraform) | n/a |

## Resources

| Name | Type |
| ---- | ---- |
| [aws_cloudfront_distribution.site](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudfront_distribution) | resource |
| [aws_cloudfront_origin_access_control.site](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudfront_origin_access_control) | resource |
| [aws_cloudwatch_log_group.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_cloudwatch_log_group.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/cloudwatch_log_group) | resource |
| [aws_iam_role.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.feed_scheduler](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role.recommendations_scheduler](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role) | resource |
| [aws_iam_role_policy.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.feed_scheduler](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_iam_role_policy.recommendations_scheduler](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/iam_role_policy) | resource |
| [aws_lambda_function.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_lambda_function.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function) | resource |
| [aws_s3_bucket.site](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket) | resource |
| [aws_s3_bucket_policy.site](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_policy) | resource |
| [aws_s3_bucket_public_access_block.site](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_public_access_block) | resource |
| [aws_s3_object.app](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) | resource |
| [aws_s3_object.feed_config](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) | resource |
| [aws_s3_object.feed_snapshot_seed](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) | resource |
| [aws_s3_object.recommendations_config](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_object) | resource |
| [aws_scheduler_schedule.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/scheduler_schedule) | resource |
| [aws_scheduler_schedule.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/scheduler_schedule) | resource |
| [aws_scheduler_schedule_group.feed_collector](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/scheduler_schedule_group) | resource |
| [aws_scheduler_schedule_group.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/scheduler_schedule_group) | resource |
| [terraform_data.build](https://registry.terraform.io/providers/hashicorp/terraform/latest/docs/resources/data) | resource |
| [archive_file.feed_collector](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file) | data source |
| [archive_file.recommendations](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file) | data source |
| [aws_bedrock_inference_profile.recommendations](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/bedrock_inference_profile) | data source |

## Inputs

| Name | Description | Type | Default | Required |
| ---- | ----------- | ---- | ------- | :------: |
| <a name="input_acm_certificate_arn"></a> [acm\_certificate\_arn](#input\_acm\_certificate\_arn) | Issued ACM certificate in us-east-1 that covers the configured CloudFront aliases | `string` | `null` | no |
| <a name="input_archive_output_directory"></a> [archive\_output\_directory](#input\_archive\_output\_directory) | Writable directory in the caller's workspace for generated Lambda ZIPs | `string` | n/a | yes |
| <a name="input_cloudfront_aliases"></a> [cloudfront\_aliases](#input\_cloudfront\_aliases) | Alternate domain names covered by the ACM certificate | `list(string)` | `[]` | no |
| <a name="input_feed_collection"></a> [feed\_collection](#input\_feed\_collection) | Private feed collection settings. Omitted fields use the application defaults. | <pre>object({<br/>    maxPages          = optional(number)<br/>    timeoutMs         = optional(number)<br/>    maxResponseBytes  = optional(number)<br/>    maxArticleAgeDays = optional(number)<br/>  })</pre> | `{}` | no |
| <a name="input_feed_collector_directory"></a> [feed\_collector\_directory](#input\_feed\_collector\_directory) | Path to work/artifact/feed-collector from npm run build | `string` | n/a | yes |
| <a name="input_feeds"></a> [feeds](#input\_feeds) | Ordered upstream feeds. IDs, names, and digest filter descriptions are public. Source URLs are private. | <pre>list(object({<br/>    id                      = string<br/>    name                    = string<br/>    url                     = string<br/>    digestFilterDescription = optional(string, "")<br/>  }))</pre> | n/a | yes |
| <a name="input_name_prefix"></a> [name\_prefix](#input\_name\_prefix) | Prefix for the deployment's S3 bucket and Lambda function names | `string` | `"personal-feed-reader"` | no |
| <a name="input_recommendations"></a> [recommendations](#input\_recommendations) | Private settings for the optional AI digest | <pre>object({<br/>    region                  = optional(string, "us-east-1")<br/>    modelId                 = optional(string, "us.openai.gpt-6-luna")<br/>    selectionPrompt         = string<br/>    descriptionInstructions = optional(string, "")<br/>    maxCandidates           = optional(number, 100)<br/>    maxRecommendations      = optional(number, 3)<br/>    historyDays             = optional(number, 7)<br/>    timeoutMs               = optional(number, 150000)<br/>    maxTokens               = optional(number, 2048)<br/>    retryMaxTokens          = optional(number, 4096)<br/>  })</pre> | `null` | no |
| <a name="input_recommendations_directory"></a> [recommendations\_directory](#input\_recommendations\_directory) | Path to work/artifact/recommendations built by npm run build:recommend. Required when recommendations are configured. | `string` | `null` | no |
| <a name="input_site_directory"></a> [site\_directory](#input\_site\_directory) | Path to the built site directory (work/artifact/site) | `string` | n/a | yes |
| <a name="input_viewer_request_lambda_arn"></a> [viewer\_request\_lambda\_arn](#input\_viewer\_request\_lambda\_arn) | Optional versioned ARN of a caller-managed Lambda@Edge viewer-request function in us-east-1 | `string` | `null` | no |

## Outputs

| Name | Description |
| ---- | ----------- |
| <a name="output_cloudfront_domain_name"></a> [cloudfront\_domain\_name](#output\_cloudfront\_domain\_name) | CloudFront distribution domain for the caller's DNS records |
| <a name="output_cloudfront_hosted_zone_id"></a> [cloudfront\_hosted\_zone\_id](#output\_cloudfront\_hosted\_zone\_id) | CloudFront hosted zone ID for Route 53 alias records |
| <a name="output_url"></a> [url](#output\_url) | HTTPS URL of the feed reader |
<!-- END_TF_DOCS -->
