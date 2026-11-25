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
├── variables.tf        Inputs (region, project name, environment).
├── main.tf             The app's infrastructure. Later issues add to it.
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

3. **Access to the team AWS account.** TODO(#65): document how teammates get
   access (IAM Identity Center/SSO, or an IAM user) and the profile name to use.
   Never commit AWS access keys, and never paste them into a `.tf` or `.tfvars` file.

Check that your credentials work:

```bash
aws sts get-caller-identity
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
- Only the infra owners run `apply`, and only after the pull request has been
  reviewed and merged to `main`. TODO(#65): confirm the names with the team.
- If `apply` says the state is locked, someone else is applying. Wait and try again.
  Don't run `terraform force-unlock` unless you're sure the other run has stopped.

### Variables

Every variable has a sensible default. To override one, copy
`terraform.tfvars.example` to `terraform.tfvars`. That file is git-ignored.

## One-time setup: creating the state bucket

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
