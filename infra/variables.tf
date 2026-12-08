variable "aws_region" {
  description = "AWS region to create resources in."
  type        = string
  default     = "us-east-1"
}

variable "budget_alert_emails" {
  description = "Email addresses that get AWS budget alerts. Set in terraform.tfvars, which is git-ignored."
  type        = list(string)

  validation {
    condition     = length(var.budget_alert_emails) > 0
    error_message = "Provide at least one email address for budget alerts."
  }
}

variable "monthly_budget_usd" {
  description = "Monthly AWS spend, in US dollars, that budget alerts are measured against."
  type        = number
  default     = 10
}

variable "project_name" {
  description = "Short name used to prefix and tag resources."
  type        = string
  default     = "huskynav"
}
