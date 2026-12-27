locals {
  reader_config = yamldecode(var.reader_config_yaml)
}

module "reader_config" {
  source = "./modules/reader-config"

  feeds            = local.reader_config.feeds
  recommendations  = try(local.reader_config.recommendations, null)
  feed_collection  = try(local.reader_config.feedCollection, {})
  external_actions = try(local.reader_config.externalActions, null)
}
