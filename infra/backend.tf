# Shared state lives in the S3 bucket created by ../bootstrap.
# Backend blocks cannot use variables, so these values are written out literally.
terraform {
  backend "s3" {
    # TODO(#65): replace with the `state_bucket_name` output of ../bootstrap once it has been applied.
    bucket = "huskynav-tfstate-ACCOUNT_ID"
    key    = "main/terraform.tfstate"
    region = "us-east-1"

    encrypt      = true
    use_lockfile = true # S3-native state locking; no DynamoDB table needed
  }
}
