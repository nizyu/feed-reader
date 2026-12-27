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

  assert {
    condition     = jsondecode(aws_s3_object.app["external-actions.json"].content) == jsondecode(file("../test/fixtures/external-actions.json")).defaultActions
    error_message = "Missing externalActions must produce the shared default list."
  }
}

run "configured_external_actions" {
  command = plan

  variables {
    reader_config_yaml = yamlencode({
      feeds           = jsondecode(file("../test/fixtures/public-feeds.json")).feeds
      externalActions = jsondecode(file("../test/fixtures/external-actions.json")).configuredActions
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
    condition     = jsondecode(aws_s3_object.app["external-actions.json"].content) == jsondecode(file("../test/fixtures/external-actions.json")).configuredActions
    error_message = "The public action manifest must preserve the configured order."
  }

  assert {
    condition     = !contains(keys(jsondecode(aws_s3_object.feed_config.content)), "externalActions")
    error_message = "The private collector config does not need action settings."
  }
}

run "disabled_external_actions" {
  command = plan

  variables {
    reader_config_yaml = yamlencode({
      feeds           = jsondecode(file("../test/fixtures/public-feeds.json")).feeds
      externalActions = []
    })
    site_directory           = "../work/artifact/site"
    feed_collector_directory = "../work/artifact/feed-collector"
    archive_output_directory = "../work/artifact/archives"
  }

  assert {
    condition     = length(jsondecode(aws_s3_object.app["external-actions.json"].content)) == 0
    error_message = "An explicitly empty list must disable all external service links."
  }
}
