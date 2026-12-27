resource "aws_s3_bucket" "site" {
  bucket_prefix = "${var.name_prefix}-"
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

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  default_root_object = "index.html"
  aliases             = var.cloudfront_aliases
  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "site"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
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
    dynamic "lambda_function_association" {
      for_each = var.viewer_request_lambda_arn == null ? [] : [var.viewer_request_lambda_arn]
      content {
        event_type = "viewer-request"
        lambda_arn = lambda_function_association.value
      }
    }
  }
  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
  viewer_certificate {
    cloudfront_default_certificate = var.acm_certificate_arn == null
    acm_certificate_arn            = var.acm_certificate_arn
    ssl_support_method             = var.acm_certificate_arn == null ? null : "sni-only"
    minimum_protocol_version       = var.acm_certificate_arn == null ? "TLSv1" : "TLSv1.2_2021"
  }

  lifecycle {
    precondition {
      condition     = (length(var.cloudfront_aliases) > 0) == (var.acm_certificate_arn != null)
      error_message = "Specify both cloudfront_aliases and acm_certificate_arn for a custom domain."
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.site.arn}/*",
        Principal = { Service = "cloudfront.amazonaws.com" },
        Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } }
      },
      {
        Effect    = "Deny", Action = "s3:GetObject", Resource = "${aws_s3_bucket.site.arn}/private/*",
        Principal = { Service = "cloudfront.amazonaws.com" }
      }
    ]
  })
}

locals {
  dist = var.site_directory
  public_feeds = nonsensitive([for feed in module.reader_config.feeds : merge(
    {
      name = feed.name
      url  = "/feeds/${feed.id}.xml"
    },
    trimspace(feed.digestFilterDescription) == "" ? {} : {
      digestFilterDescription = trimspace(feed.digestFilterDescription)
    }
  )])
  daily_feed = {
    name            = "今日のおすすめ"
    url             = "/${local.recommendations_key}"
    showDescription = true
  }
  deployed_feeds_json = jsonencode(concat(
    local.recommendations_enabled ? [local.daily_feed] : [],
    local.public_feeds
  ))
  public_manifests = {
    "feeds.json"            = local.deployed_feeds_json
    "external-actions.json" = jsonencode(nonsensitive(module.reader_config.external_actions))
  }
  mime = {
    js          = "application/javascript", css = "text/css", html = "text/html",
    png         = "image/png", xml = "application/xml", json = "application/json",
    webmanifest = "application/manifest+json"
  }
}

resource "aws_s3_object" "app" {
  for_each = {
    for path in setunion(fileset(local.dist, "**"), keys(local.public_manifests)) : path => lookup(local.public_manifests, path, null)
  }
  bucket        = aws_s3_bucket.site.id
  key           = each.key
  source        = each.value == null ? "${local.dist}/${each.key}" : null
  content       = each.value
  source_hash   = each.value == null ? filemd5("${local.dist}/${each.key}") : md5(each.value)
  content_type  = lookup(local.mime, element(reverse(split(".", each.key)), 0), "application/octet-stream")
  cache_control = startswith(each.key, "assets/") ? "public,max-age=31536000,immutable" : "no-cache"
}

resource "terraform_data" "build" {
  lifecycle {
    precondition {
      condition     = fileexists("${local.dist}/index.html") && fileexists("${local.dist}/sw.js")
      error_message = "site_directory must contain index.html and sw.js from npm run build."
    }
  }
}
