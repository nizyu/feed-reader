mock_provider "aws" {}
mock_provider "archive" {}

run "public_feed_manifest" {
  command = plan

  variables {
    feeds                    = jsondecode(file("../test/fixtures/public-feeds.json")).feeds
    site_directory           = "../work/artifact/site"
    feed_collector_directory = "../work/artifact/feed-collector"
    archive_output_directory = "../work/artifact/archives"
  }

  assert {
    condition     = jsondecode(aws_s3_object.app["feeds.json"].content) == jsondecode(file("../test/fixtures/public-feeds.json")).publicFeeds
    error_message = "The published feeds.json must contain exactly the fields and values in the shared fixture."
  }
}
