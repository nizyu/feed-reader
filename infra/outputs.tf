output "url" {
  description = "HTTPS URL of the feed reader"
  value       = "https://${aws_cloudfront_distribution.site.domain_name}"
}
