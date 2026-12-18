# Repository guide

- Start with the [README](README.md) for local setup. Follow its documentation links for configuration, deployment, and tests. Use the [add-feed skill](.agents/skills/add-feed/SKILL.md) for feed-specific extraction work.
- Keep feed-specific extractors and fixtures in the deployment repository or in the ignored `work/extractors/` directory. Keep the discovery and extraction interfaces in this repository.
- Preserve the public/private boundary. The browser uses generated RSS and the allowlisted `feeds.json` fields. Keep upstream URLs, recommendation preferences, and candidate snapshots in private configuration or storage.
- Preserve the independent update paths for public feed snapshots and private digest candidates. Keep older snapshots readable when changing candidate fields.
- Check both local and AWS paths when changing configuration, manifests, or collection behavior. Regenerate the Terraform reference with `terraform-docs infra` when changing module inputs, outputs, or resources.
