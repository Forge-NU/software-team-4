variable "aws_region" {
  description = "AWS region for the state bucket. Must match `region` in ../backend.tf."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Prefix for the state bucket name."
  type        = string
  default     = "huskynav"
}

variable "noncurrent_version_retention_days" {
  description = "How many days old versions of the state file are kept before S3 deletes them."
  type        = number
  default     = 90
}
