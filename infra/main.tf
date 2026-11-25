# Infrastructure for the app (database, backend, routing server, ...) is added
# here by later issues.
#
# For now this only looks up which AWS account the current credentials belong
# to. That makes `terraform plan` a real check that your credentials and the
# shared state both work, without creating anything.
data "aws_caller_identity" "current" {}
