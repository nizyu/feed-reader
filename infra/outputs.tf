output "url" {
  description = "HTTPS URL of the feed reader"
  value       = "https://${coalesce(try(var.cloudfront_aliases[0], null), aws_cloudfront_distribution.site.domain_name)}"
}

output "cloudfront_domain_name" {
  description = "CloudFront distribution domain for the caller's DNS records"
  value       = aws_cloudfront_distribution.site.domain_name
}

output "cloudfront_hosted_zone_id" {
  description = "CloudFront hosted zone ID for Route 53 alias records"
  value       = aws_cloudfront_distribution.site.hosted_zone_id
}
