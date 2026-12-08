output "state_bucket_name" {
  description = "Put this in `bucket` in ../backend.tf."
  value       = aws_s3_bucket.tf_state.bucket
}

output "state_bucket_arn" {
  description = "ARN of the state bucket, for IAM policies that grant access to it."
  value       = aws_s3_bucket.tf_state.arn
}

output "aws_region" {
  description = "Region of the state bucket. Must match `region` in ../backend.tf."
  value       = var.aws_region
}
