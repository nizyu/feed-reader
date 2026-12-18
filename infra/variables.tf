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
  description = "Path to the built site directory (work/artifact/site)"
}

variable "feed_collector_directory" {
  type        = string
  description = "Path to work/artifact/feed-collector from npm run build"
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
  description = "Path to work/artifact/recommendations built by npm run build:recommend. Required when recommendations are configured."
}

variable "feeds" {
  type = list(object({
    id                      = string
    name                    = string
    url                     = string
    digestFilterDescription = optional(string, "")
  }))
  sensitive   = true
  description = "Ordered upstream feeds. IDs, names, and digest filter descriptions are public. Source URLs are private."

  validation {
    condition = alltrue([
      for feed in var.feeds : can(regex("^[a-z0-9][a-z0-9-]{0,63}$", feed.id)) &&
      trimspace(feed.name) != "" && can(regex("^https?://[^/[:space:]]+", feed.url))
    ]) && length(distinct([for feed in var.feeds : feed.id])) == length(var.feeds)
    error_message = "Use unique lowercase feed IDs and nonempty names with absolute HTTP(S) URLs."
  }
}

variable "recommendations" {
  type = object({
    region                  = optional(string, "us-east-1")
    modelId                 = optional(string, "us.openai.gpt-6-luna")
    selectionPrompt         = string
    descriptionInstructions = optional(string, "")
    maxCandidates           = optional(number, 100)
    maxRecommendations      = optional(number, 3)
    historyDays             = optional(number, 7)
    timeoutMs               = optional(number, 150000)
    maxTokens               = optional(number, 2048)
    retryMaxTokens          = optional(number, 4096)
  })
  sensitive   = true
  default     = null
  description = "Private settings for the optional AI digest"

  validation {
    condition = var.recommendations == null ? true : (
      var.recommendations.region == "us-east-1" &&
      contains([
        "us.openai.gpt-6-luna",
        "openai.gpt-oss-20b-1:0",
        "openai.gpt-oss-120b-1:0",
        "us.amazon.nova-2-lite-v1:0",
        "us.amazon.ergo-1.0",
        "us.anthropic.claude-haiku-5-5",
      ], var.recommendations.modelId) &&
      try(trimspace(var.recommendations.selectionPrompt) != "", false)
    )
    error_message = "Specify a supported us-east-1 model and a nonempty selectionPrompt."
  }

  validation {
    condition = var.recommendations == null ? true : alltrue([
      for limit in [var.recommendations.maxCandidates, var.recommendations.maxRecommendations, var.recommendations.historyDays, var.recommendations.timeoutMs, var.recommendations.maxTokens, var.recommendations.retryMaxTokens] :
      limit >= 1 && limit <= 9007199254740991 && floor(limit) == limit
    ])
    error_message = "Numeric recommendation limits must be positive safe integers."
  }
}

variable "feed_collection" {
  description = "Private feed collection settings. Omitted fields use the application defaults."
  type = object({
    maxPages          = optional(number)
    timeoutMs         = optional(number)
    maxResponseBytes  = optional(number)
    maxArticleAgeDays = optional(number)
  })
  default  = {}
  nullable = false

  validation {
    condition = alltrue([
      for value in values(var.feed_collection) :
      value == null ? true : value >= 1 && value == floor(value) && value <= 9007199254740991
    ])
    error_message = "Feed collection settings must be positive safe integers."
  }
}
