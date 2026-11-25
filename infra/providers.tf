provider "aws" {
  region = var.aws_region

  # Every resource Terraform creates gets these tags, so it is easy to see in the
  # AWS console what belongs to this project and that it is managed by Terraform.
  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
