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

variable "api_directory" {
  type        = string
  description = "Path to the api-dist directory built from the same application revision"
}

variable "archive_output_directory" {
  type        = string
  description = "Writable directory in the caller's workspace for generated Lambda ZIPs"
}

variable "auth_sha256" {
  type        = string
  sensitive   = true
  description = "SHA-256 hex digest of username:password"

  validation {
    condition     = can(regex("^[0-9a-f]{64}$", var.auth_sha256))
    error_message = "Supply a lowercase SHA-256 digest."
  }
}

variable "recommendations_directory" {
  type        = string
  default     = null
  description = "Path to .reader/deploy built by npm run build:recommend. Leave null to omit daily recommendations."
}
