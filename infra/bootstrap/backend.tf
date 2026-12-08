# The state for this config lives in the bucket the config itself creates.
# It started as local state and was migrated here after the first apply;
# see "One-time setup" in ../README.md.
terraform {
  backend "s3" {
    bucket = "huskynav-tfstate-749771281035"
    key    = "bootstrap/terraform.tfstate"
    region = "us-east-1"

    encrypt      = true
    use_lockfile = true
  }
}
