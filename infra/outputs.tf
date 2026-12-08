output "aws_account_id" {
  description = "AWS account the current credentials point at."
  value       = data.aws_caller_identity.current.account_id
}

output "aws_region" {
  description = "AWS region resources are created in."
  value       = var.aws_region
}

output "budget_name" {
  description = "Name of the monthly AWS budget that sends cost alerts."
  value       = aws_budgets_budget.monthly.name
}
