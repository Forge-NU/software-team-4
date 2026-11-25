terraform {
  # Any 1.x release from 1.17 on. CI runs the exact version in .github/workflows/terraform.yml.
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source = "hashicorp/aws"
      # Any 6.x release from 6.74 on. The exact build is recorded in .terraform.lock.hcl.
      version = "~> 6.74"
    }
  }
}
