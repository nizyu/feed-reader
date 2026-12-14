variable "name_prefix" {
  type        = string
  description = "Prefix for the deployment's S3 bucket and Lambda function names"
  default     = "personal-feed-reader"

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{0,35}$", var.name_prefix))
    error_message = "Use 1–36 lowercase letters, digits, or hyphens, starting with a letter or digit."
  }
}

variable "site_directory" {
  type        = string
  description = "Path to the dist directory built from the application"
}

variable "feed_collector_directory" {
  type        = string
  description = "Path to .reader/feed-deploy from npm run build"
}

variable "archive_output_directory" {
  type        = string
  description = "Writable directory in the caller's workspace for generated Lambda ZIPs"
}

variable "viewer_request_lambda_arn" {
  type        = string
  default     = null
  description = "Optional versioned ARN of a caller-managed Lambda@Edge viewer-request function in us-east-1"

  validation {
    condition     = var.viewer_request_lambda_arn == null || can(regex("^arn:aws:lambda:us-east-1:[0-9]{12}:function:[A-Za-z0-9_-]+:[1-9][0-9]*$", var.viewer_request_lambda_arn))
    error_message = "Supply a us-east-1 Lambda function version ARN."
  }
}

variable "acm_certificate_arn" {
  type        = string
  default     = null
  description = "Issued ACM certificate in us-east-1 that covers the configured CloudFront aliases"

  validation {
    condition     = var.acm_certificate_arn == null || can(regex("^arn:aws:acm:us-east-1:[0-9]{12}:certificate/[0-9a-f-]+$", var.acm_certificate_arn))
    error_message = "Supply an ACM certificate ARN from us-east-1."
  }
}

variable "cloudfront_aliases" {
  type        = list(string)
  default     = []
  description = "Alternate domain names covered by the ACM certificate"
}

variable "recommendations_directory" {
  type        = string
  default     = null
  description = "Path to .reader/deploy built by npm run build:recommend. Leave null to omit daily recommendations."
}
