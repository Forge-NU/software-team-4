# Shared lookups used across the configuration. Infrastructure itself goes in
# one file per component (budget.tf, and later e.g. database.tf, api.tf,
# routing.tf); see infra/README.md.
#
# This looks up which AWS account the current credentials belong to, so
# `terraform plan` also checks that your credentials work.
data "aws_caller_identity" "current" {}
