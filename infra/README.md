# Infrastructure (Terraform)

Our AWS infrastructure is defined here as code. You edit `.tf` files, review the
change in a pull request, and Terraform makes AWS match the code.

Terraform remembers what it created in a **state file**. Ours lives in one shared,
versioned, encrypted S3 bucket, so everyone on the team sees the same state. While
someone runs `apply`, Terraform puts a lock file next to the state so two people
can't change things at the same time.

## Layout

```
infra/
├── bootstrap/          Creates the S3 state bucket. Applied once, by hand.
├── backend.tf          Tells Terraform to keep state in that bucket.
├── versions.tf         Pinned Terraform and AWS provider versions.
├── providers.tf        AWS region and the tags added to every resource.
├── variables.tf        Inputs (region, project name, budget settings).
├── main.tf             Shared lookups used by the component files.
├── budget.tf           Monthly AWS cost alert emailed to the team.
├── outputs.tf          Values Terraform prints after a plan or apply.
├── terraform.tfvars.example
└── .terraform.lock.hcl Exact provider builds. Commit it and don't edit it by hand.
```

## Prerequisites

1. **Terraform 1.17 or newer** (1.x):

   ```bash
   brew tap hashicorp/tap
   brew install hashicorp/tap/terraform
   ```

   On Windows, use `winget install Hashicorp.Terraform`.

2. **AWS CLI v2**:

   ```bash
   brew install awscli
   ```

3. **Access to the team AWS account.** Ask our team lead, Rhea, for an IAM user
   in the team account with the `HuskyNavTerraform` policy attached. Set it up
   as a profile named `huskynav`:

   ```bash
   aws configure --profile huskynav
   export AWS_PROFILE=huskynav    # run this in each new terminal, or add it to ~/.zshrc
   ```

   Never commit AWS keys, and never paste a secret access key into a `.tf` or
   `.tfvars` file, a chat, an issue or a PR. If one leaks, ask Rhea to delete it
   and give you a new one.

   `HuskyNavTerraform` only covers the state bucket and the budget. When a PR
   adds a new kind of AWS resource, Rhea has to extend the policy before anyone
   can `plan` or `apply` it.

Check that your credentials work:

```bash
aws sts get-caller-identity --profile huskynav
```

## Everyday use

Run these from `infra/`:

```bash
terraform init                       # first time, and after provider or backend changes
terraform fmt                        # format your changes (CI fails on unformatted files)
terraform validate                   # catch syntax and type errors
terraform plan                       # show what would change. Read-only and safe
```

`plan` doesn't change anything. Paste its output into your pull request so
reviewers can see the effect of your change.

### Who runs `apply`

`terraform apply` makes real changes in AWS and can cost money.

- Anyone can run `plan`.
- Only Somayah and Rhea run `apply`, and only after the pull request has been
  reviewed and merged to `main`.
- If `apply` says the state is locked, someone else is applying. Wait and try again.
  Don't run `terraform force-unlock` unless you're sure the other run has stopped.

### Variables

Copy `terraform.tfvars.example` to `terraform.tfvars`. That file is git-ignored.

- `budget_alert_emails` is required, so `plan` stops and asks for it if it's
  missing. Use the same addresses as everyone else. Otherwise your `plan` will
  show the budget alert's recipients changing. Get the current list from
  Somayah or Rhea.
- Every other variable has a default.

### Adding infrastructure

There is one environment, and all of it lives in this folder with one state file.
Put each component in its own file named after it, such as `database.tf`,
`api.tf` or `routing.tf`. Keep shared lookups in `main.tf`. Add the component's
variables to `variables.tf` and its outputs to `outputs.tf`, keeping both in
alphabetical order.

### Budget alert

`budget.tf` emails `budget_alert_emails` when AWS spending for the **whole
account** this month passes 80% of `monthly_budget_usd` and again when it passes
100%. It also emails when AWS forecasts that the month will end over the limit.
Spending data updates a few times a day, so alerts can lag by several hours.
Raise `monthly_budget_usd` when you add resources that are expected to cost more.

## One-time setup: creating the state bucket

> **Already done for the team account (December 2026).** The bucket
> `huskynav-tfstate-749771281035` exists, and the state for both `bootstrap/`
> and `infra/` is kept in it. Skip this section. It's here for reference, or in
> case the project ever moves to a new AWS account.

This has to happen once per AWS account, before anyone can run `terraform init`
in `infra/`. It's needed because the bucket that stores the state can't be created
by the configuration that keeps its state in it.

1. Create the bucket. Bootstrap keeps its state locally for now:

   ```bash
   cd infra/bootstrap
   terraform init
   terraform plan
   terraform apply
   ```

2. Copy the `state_bucket_name` output into `bucket` in `infra/backend.tf`, then
   commit that change.

3. Move bootstrap's own state into the bucket so it isn't only on one laptop.
   Create `infra/bootstrap/backend.tf`:

   ```hcl
   terraform {
     backend "s3" {
       bucket       = "<state_bucket_name>"
       key          = "bootstrap/terraform.tfstate"
       region       = "us-east-1"
       encrypt      = true
       use_lockfile = true
     }
   }
   ```

   Then run `terraform init -migrate-state` in `infra/bootstrap`, answer `yes`, and
   delete the local `terraform.tfstate*` files. Commit `backend.tf`.

4. Start using the shared state from the main configuration:

   ```bash
   cd ..
   terraform init
   terraform plan
   ```

## Upgrading Terraform or the AWS provider

1. Change the version constraint in **both** `versions.tf` files, and change
   `terraform_version` in `.github/workflows/terraform.yml`.
2. Run `terraform init -upgrade` in both `infra/` and `infra/bootstrap/`.
3. Regenerate the lock file for every platform the team uses:

   ```bash
   terraform providers lock -platform=darwin_arm64 -platform=darwin_amd64 -platform=linux_amd64 -platform=windows_amd64
   ```

4. Commit the updated `.terraform.lock.hcl` files.

## CI

`.github/workflows/terraform.yml` runs `terraform fmt -check`, `terraform init
-backend=false` and `terraform validate` on both configurations for every pull
request. It doesn't use AWS credentials and never runs `plan` or `apply`.
