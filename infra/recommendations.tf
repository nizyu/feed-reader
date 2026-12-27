locals {
  recommendations_enabled    = nonsensitive(module.reader_config.recommendations != null)
  recommendations_key        = "summaries/daily.xml"
  recommendations_config_key = "private/config/recommendations.json"
  recommendations_model = local.recommendations_enabled ? nonsensitive({
    modelId = module.reader_config.recommendations.modelId
    region  = module.reader_config.recommendations.region
  }) : null
  recommendations_mantle  = local.recommendations_enabled ? local.recommendations_model.modelId == "google.gemma-4-31b" : false
  recommendations_profile = local.recommendations_enabled ? startswith(local.recommendations_model.modelId, "us.") : false
  recommendations_name    = "${var.name_prefix}-daily"

  recommendations_model_id = local.recommendations_enabled ? trimprefix(local.recommendations_model.modelId, "us.") : ""
  recommendations_source_arn = local.recommendations_enabled ? join("", [
    "arn:aws:bedrock:", local.recommendations_model.region, "::foundation-model/", local.recommendations_model_id
  ]) : null
}

data "aws_bedrock_inference_profile" "recommendations" {
  count                = local.recommendations_profile ? 1 : 0
  region               = local.recommendations_model.region
  inference_profile_id = local.recommendations_model.modelId
}

data "aws_caller_identity" "recommendations" {
  count = local.recommendations_mantle ? 1 : 0
}

data "archive_file" "recommendations" {
  count       = local.recommendations_enabled ? 1 : 0
  type        = "zip"
  source_dir  = var.recommendations_directory
  output_path = "${var.archive_output_directory}/${local.recommendations_name}.zip"

  lifecycle {
    precondition {
      condition     = var.recommendations_directory == null ? false : fileexists("${var.recommendations_directory}/handler.mjs")
      error_message = "Run npm run build:recommend before enabling daily recommendations."
    }
  }
}

resource "aws_s3_object" "recommendations_config" {
  count  = local.recommendations_enabled ? 1 : 0
  bucket = aws_s3_bucket.site.id
  key    = local.recommendations_config_key
  content = jsonencode({
    recommendations = module.reader_config.recommendations
    outputBucket    = aws_s3_bucket.site.id
  })
  content_type = "application/json"
}

resource "aws_cloudwatch_log_group" "recommendations" {
  count             = local.recommendations_enabled ? 1 : 0
  name              = "/aws/lambda/${local.recommendations_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "recommendations" {
  count = local.recommendations_enabled ? 1 : 0
  name  = local.recommendations_name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

locals {
  recommendations_bedrock_statements = concat(
    [for profile in data.aws_bedrock_inference_profile.recommendations : {
      Effect = "Allow", Action = "bedrock:InvokeModel", Resource = profile.inference_profile_arn
    }],
    [for profile in data.aws_bedrock_inference_profile.recommendations : {
      Effect = "Allow", Action = "bedrock:InvokeModel"
      Resource = distinct(concat(
        [local.recommendations_source_arn],
        [for model in profile.models : model.model_arn]
      ))
      Condition = {
        StringEquals = { "bedrock:InferenceProfileArn" = profile.inference_profile_arn }
      }
    }],
    local.recommendations_enabled && !local.recommendations_profile && !local.recommendations_mantle ? [{
      Effect = "Allow", Action = "bedrock:InvokeModel", Resource = local.recommendations_source_arn
    }] : [],
    [for identity in data.aws_caller_identity.recommendations : {
      Effect   = "Allow"
      Action   = "bedrock-mantle:CreateInference"
      Resource = "arn:aws:bedrock-mantle:${local.recommendations_model.region}:${identity.account_id}:project/default"
      Condition = {
        StringEquals = { "bedrock-mantle:Model" = local.recommendations_model.modelId }
      }
    }]
  )
}

resource "aws_iam_role_policy" "recommendations" {
  count = local.recommendations_enabled ? 1 : 0
  name  = "generate-daily-rss"
  role  = aws_iam_role.recommendations[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(local.recommendations_bedrock_statements, [
      {
        Effect = "Allow", Action = "s3:GetObject"
        Resource = [
          "${aws_s3_bucket.site.arn}/${local.feed_snapshot_key}",
          "${aws_s3_bucket.site.arn}/${local.recommendations_config_key}",
          "${aws_s3_bucket.site.arn}/${local.recommendations_key}"
        ]
      },
      {
        Effect   = "Allow", Action = "s3:PutObject"
        Resource = "${aws_s3_bucket.site.arn}/${local.recommendations_key}"
      },
      {
        Effect   = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.recommendations[0].arn}:log-stream:*"
      }
    ])
  })
}

resource "aws_lambda_function" "recommendations" {
  count            = local.recommendations_enabled ? 1 : 0
  function_name    = local.recommendations_name
  role             = aws_iam_role.recommendations[0].arn
  runtime          = "nodejs26.x"
  handler          = "handler.handler"
  filename         = data.archive_file.recommendations[0].output_path
  source_code_hash = data.archive_file.recommendations[0].output_base64sha256
  timeout          = 180
  memory_size      = 256

  environment {
    variables = {
      READER_CONFIG_URI = "s3://${aws_s3_bucket.site.id}/${local.recommendations_config_key}"
    }
  }
  depends_on = [aws_iam_role_policy.recommendations]
}

resource "aws_scheduler_schedule_group" "recommendations" {
  count = local.recommendations_enabled ? 1 : 0
  name  = local.recommendations_name
}

resource "aws_iam_role" "recommendations_scheduler" {
  count = local.recommendations_enabled ? 1 : 0
  name  = "${local.recommendations_name}-scheduler"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "scheduler.amazonaws.com" }
      Condition = {
        ArnEquals = { "aws:SourceArn" = aws_scheduler_schedule_group.recommendations[0].arn }
      }
    }]
  })
}

resource "aws_iam_role_policy" "recommendations_scheduler" {
  count = local.recommendations_enabled ? 1 : 0
  name  = "invoke-daily-rss"
  role  = aws_iam_role.recommendations_scheduler[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.recommendations[0].arn
    }]
  })
}

resource "aws_scheduler_schedule" "recommendations" {
  count                        = local.recommendations_enabled ? 1 : 0
  name                         = "daily"
  group_name                   = aws_scheduler_schedule_group.recommendations[0].name
  schedule_expression          = "cron(5 7,19 * * ? *)"
  schedule_expression_timezone = "Asia/Tokyo"
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_lambda_function.recommendations[0].arn
    role_arn = aws_iam_role.recommendations_scheduler[0].arn
  }
  depends_on = [aws_iam_role_policy.recommendations_scheduler, aws_s3_object.feed_snapshot_seed, aws_s3_object.recommendations_config]
}
