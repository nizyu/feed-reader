terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}

provider "aws" {
  region = "us-east-1" # Lambda@Edge requires this region.
}

variable "auth_sha256" {
  type        = string
  sensitive   = true
  description = "SHA-256 hex digest of username:password"
  validation {
    condition     = can(regex("^[a-f0-9]{64}$", var.auth_sha256))
    error_message = "Supply a lowercase SHA-256 digest."
  }
}

resource "aws_s3_bucket" "site" {
  bucket_prefix = "personal-feed-reader-"
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = aws_s3_bucket.site.id
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_iam_role" "edge" {
  name_prefix = "reader-edge-"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Action = "sts:AssumeRole",
      Principal = { Service = ["lambda.amazonaws.com", "edgelambda.amazonaws.com"] }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "logs" {
  role       = aws_iam_role.edge.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

data "archive_file" "auth" {
  type                    = "zip"
  source_content          = templatefile("${path.module}/auth.js.tftpl", { auth_sha256 = var.auth_sha256 })
  source_content_filename = "index.js"
  output_path             = "${path.module}/auth.zip"
}

resource "aws_lambda_function" "auth" {
  function_name    = "personal-feed-reader-auth"
  role             = aws_iam_role.edge.arn
  runtime          = "nodejs22.x"
  handler          = "index.handler"
  filename         = data.archive_file.auth.output_path
  source_code_hash = data.archive_file.auth.output_base64sha256
  publish          = true
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  default_root_object = "index.html"
  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "site"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }
  origin {
    origin_id                = "api"
    domain_name              = trimsuffix(trimprefix(aws_lambda_function_url.api.function_url, "https://"), "/")
    origin_access_control_id = aws_cloudfront_origin_access_control.api.id
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }
  ordered_cache_behavior {
    path_pattern           = "/api/*"
    target_origin_id       = "api"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    min_ttl                = 0
    default_ttl            = 0
    max_ttl                = 300
    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }
    lambda_function_association {
      event_type = "viewer-request"
      lambda_arn = aws_lambda_function.auth.qualified_arn
    }
  }
  default_cache_behavior {
    target_origin_id       = "site"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    min_ttl                = 0
    default_ttl            = 0
    max_ttl                = 31536000
    forwarded_values {
      query_string = false
      cookies {
        forward = "none"
      }
    }
    lambda_function_association {
      event_type = "viewer-request"
      lambda_arn = aws_lambda_function.auth.qualified_arn
    }
  }
  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.site.arn}/*",
      Principal = { Service = "cloudfront.amazonaws.com" },
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } }
    }]
  })
}

locals {
  dist = "${path.module}/../dist"
  mime = {
    js          = "application/javascript", css = "text/css", html = "text/html",
    png         = "image/png", xml = "application/xml", json = "application/json",
    webmanifest = "application/manifest+json"
  }
}

resource "aws_s3_object" "app" {
  for_each      = fileset(local.dist, "**")
  bucket        = aws_s3_bucket.site.id
  key           = each.value
  source        = "${local.dist}/${each.value}"
  source_hash   = filemd5("${local.dist}/${each.value}")
  content_type  = lookup(local.mime, element(reverse(split(".", each.value)), 0), "application/octet-stream")
  cache_control = startswith(each.value, "assets/") ? "public,max-age=31536000,immutable" : "no-cache"
}

resource "terraform_data" "build" {
  lifecycle {
    precondition {
      condition     = fileexists("${local.dist}/index.html") && fileexists("${local.dist}/sw.js")
      error_message = "Run npm ci and npm run build before Terraform."
    }
  }
}

output "url" {
  value = "https://${aws_cloudfront_distribution.site.domain_name}"
}
