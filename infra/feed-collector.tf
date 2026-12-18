locals {
  feed_collector_name = "${var.name_prefix}-feeds"
  feed_snapshot_key   = "private/feed-snapshot.json"
  feed_config_key     = "private/config/feeds.json"
}

data "archive_file" "feed_collector" {
  type        = "zip"
  source_file = "${var.feed_collector_directory}/handler.mjs"
  output_path = "${var.archive_output_directory}/${local.feed_collector_name}.zip"
}

resource "aws_s3_object" "feed_config" {
  bucket = aws_s3_bucket.site.id
  key    = local.feed_config_key
  content = jsonencode({
    feeds          = module.reader_config.feeds
    feedCollection = { for key, value in module.reader_config.feed_collection : key => value if value != null }
    outputBucket   = aws_s3_bucket.site.id
  })
  content_type = "application/json"
}

resource "aws_s3_object" "feed_snapshot_seed" {
  bucket       = aws_s3_bucket.site.id
  key          = local.feed_snapshot_key
  content      = "{}"
  content_type = "application/json"

  lifecycle {
    ignore_changes = [content]
  }
}

resource "aws_cloudwatch_log_group" "feed_collector" {
  name              = "/aws/lambda/${local.feed_collector_name}"
  retention_in_days = 14
}

resource "aws_iam_role" "feed_collector" {
  name = local.feed_collector_name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "feed_collector" {
  name = "publish-feed-snapshots"
  role = aws_iam_role.feed_collector.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.site.arn}/${local.feed_snapshot_key}" },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.site.arn}/${local.feed_config_key}" },
      {
        Effect    = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.site.arn
        Condition = { StringEquals = { "s3:prefix" = "feeds/" } }
      },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.site.arn}/feeds/*.xml" },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.feed_collector.arn}:log-stream:*" }
    ]
  })
}

resource "aws_lambda_function" "feed_collector" {
  function_name    = local.feed_collector_name
  role             = aws_iam_role.feed_collector.arn
  runtime          = "nodejs22.x"
  handler          = "handler.handler"
  filename         = data.archive_file.feed_collector.output_path
  source_code_hash = data.archive_file.feed_collector.output_base64sha256
  timeout          = 120
  memory_size      = 256

  environment {
    variables = {
      READER_CONFIG_URI = "s3://${aws_s3_bucket.site.id}/${local.feed_config_key}"
    }
  }
  depends_on = [aws_iam_role_policy.feed_collector]
}

resource "aws_scheduler_schedule_group" "feed_collector" {
  name = local.feed_collector_name
}

resource "aws_iam_role" "feed_scheduler" {
  name = "${local.feed_collector_name}-scheduler"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Action = "sts:AssumeRole", Principal = { Service = "scheduler.amazonaws.com" }
      Condition = { ArnEquals = { "aws:SourceArn" = aws_scheduler_schedule_group.feed_collector.arn } }
    }]
  })
}

resource "aws_iam_role_policy" "feed_scheduler" {
  name = "invoke-feed-collector"
  role = aws_iam_role.feed_scheduler.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.feed_collector.arn }
    ]
  })
}

resource "aws_scheduler_schedule" "feed_collector" {
  name                         = "hourly"
  group_name                   = aws_scheduler_schedule_group.feed_collector.name
  schedule_expression          = "cron(0 * * * ? *)"
  schedule_expression_timezone = "Asia/Tokyo"
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_lambda_function.feed_collector.arn
    role_arn = aws_iam_role.feed_scheduler.arn
  }
  depends_on = [aws_iam_role_policy.feed_scheduler, aws_s3_object.feed_snapshot_seed, aws_s3_object.feed_config]
}
