mock_provider "aws" {}
mock_provider "archive" {}

run "public_feed_manifest" {
  command = plan

  variables {
    reader_config_yaml = yamlencode({
      feeds          = jsondecode(file("../test/fixtures/public-feeds.json")).feeds
      feedCollection = { maxPages = 2 }
    })
    site_directory           = "../work/artifact/site"
    feed_collector_directory = "../work/artifact/feed-collector"
    archive_output_directory = "../work/artifact/archives"
  }

  override_resource {
    target          = aws_s3_bucket.site
    override_during = plan
    values          = { id = "reader-test-bucket" }
  }

  assert {
    condition     = jsondecode(aws_s3_object.feed_config.content).feedCollection == { maxPages = 2 }
    error_message = "Feed collection settings must be written to the private S3 object."
  }

  assert {
    condition     = jsondecode(aws_s3_object.app["feeds.json"].content) == jsondecode(file("../test/fixtures/public-feeds.json")).publicFeeds
    error_message = "The published feeds.json must contain exactly the fields and values in the shared fixture."
  }
}
