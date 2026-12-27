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
    articleFetchTimeoutMs   = optional(number, 10000)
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
        "google.gemma-4-31b",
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
      for limit in [var.recommendations.maxCandidates, var.recommendations.maxRecommendations, var.recommendations.historyDays, var.recommendations.timeoutMs, var.recommendations.articleFetchTimeoutMs, var.recommendations.maxTokens, var.recommendations.retryMaxTokens] :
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

variable "external_actions" {
  type        = list(string)
  default     = ["chatgpt", "raindrop", "hatena"]
  nullable    = false
  description = "Public ordered list of built-in article action IDs."

  validation {
    condition = alltrue([
      for action in var.external_actions :
      try(contains(["chatgpt", "raindrop", "hatena"], action), false)
    ]) && length(distinct(var.external_actions)) == length(var.external_actions)
    error_message = "externalActions must be a list of unique supported action IDs."
  }
}
