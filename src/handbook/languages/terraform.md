---
title: Terraform and OpenTofu
about: Infrastructure code that destroys nothing by surprise, keeps secrets out of the state and gives the same plan to everybody.
language: terraform
checked: 2026-12
versions: Terraform 1.17 (October 2026) and OpenTofu 1.13 are the newest. They parted after 1.5 and are no longer the same: read required_version, .terraform-version and the CI to know which one the project uses.
---
The code says what must exist, the state says what the tool believes to exist, and the cloud what there really is. Damage comes from the
distance between the three, and from a change that looks small and means “destroy and create again”.

## How a configuration is written
kind: idiom
when: resource, module, variable, output, locals, provider, dynamic, templatefile, jsonencode
- One state for each environment and for each part that changes at its own pace: network, data, applications. Not one for the whole company: a plan of a thousand resources is read by nobody.
- Environments are separate folders or separate values with a backend of their own. `terraform workspace` keeps them in the same backend, with the same credentials: a forgotten `select` works on production.
- A module has a purpose (“a service with its queue”), not one resource dressed up. It declares `required_providers`, never a `provider` block: with one inside, the module does not accept `count` or `for_each`, and cannot be removed cleanly.
- Policies and other JSON with `jsonencode` or the data source of the provider, not text put together by hand. Files with `templatefile`.
- Names that must be unique, and `create_before_destroy`: `name_prefix`, otherwise the new one clashes with the old.
- `provisioner`, `null_resource`, `local-exec` are the last choice: they are not in the plan and are not repeated. An image, `user_data`, or a resource of the provider.
- Do not manage the same thing twice: rules written inside `aws_security_group` and also as separate resources remove each other at every apply.

## Read the plan
kind: errors
when: plan, apply, destroy, forces replacement, -target, -replace, prevent_destroy, ignore_changes, create_before_destroy, detailed-exitcode, force-unlock
- Before anything else look for `must be replaced` and `forces replacement`: on a database, a disk, an address it is loss of data.
- In CI: `plan -out=tfplan`, a person reads it, `apply tfplan`. An `apply -auto-approve` that plans again may do something nobody read. `-detailed-exitcode` gives 2 when there are changes: run every night, it finds what was changed by hand.
- `prevent_destroy` stops a plan that destroys, but goes away with the block: whoever deletes the resource from the code deletes the protection too. Switch on also the one of the cloud (`deletion_protection`).
- `ignore_changes` only for fields that somebody else rules, such as the number of instances of an autoscaler, with a comment. `all` means no longer managed.
- `-target` is for getting out of trouble: it leaves the rest half done. For a new copy of one resource, `-replace=ADDRESS`; `taint` is the old way.
- An apply that fails half way has changed things: the state knows it. Correct and apply again, do not edit the state.
- `force-unlock` only when you know that the process that took the lock is dead.

## count, for_each and changes of name
kind: pitfalls
when: count, for_each, count.index, toset, moved, removed, import, state mv, state rm, each.key, each.value
- `count` over a list: take away the first element and all the others move by one, that is, they are destroyed and made again. `for_each` with a map or a set of keys that do not change. `count` only for none or one.
- The keys of `for_each` must be known at plan time: names written by you, not ids made by other resources, and not secret values.
- Renaming a resource, or moving it to a module, destroys it unless you write it:
```hcl
moved {
  from = aws_instance.web[0]
  to   = module.web.aws_instance.this["a"]
}
```
- Leave `moved` blocks where they are as long as somebody may still have the old state, always in published modules.
- To stop managing without destroying: a `removed` block with `from = aws_x.y` and, inside, `lifecycle { destroy = false }` (1.7+; OpenTofu before 1.10 takes only `from`), not `state rm` by hand.
- To take in what exists: an `import` block with `to` and `id` (1.5+), then a plan with no changes. `plan -generate-config-out=new.tf` writes a first draft to be cleaned.
- `depends_on` on a module or a data source puts off its reading to the apply, and the plan fills with “known after apply”. Refer to an attribute instead.

## State
kind: data
when: backend, terraform.tfstate, s3, dynamodb_table, use_lockfile, azurerm, gcs, terraform_remote_state, encryption, state pull
- The state holds every value in clear, passwords included, also those marked `sensitive`. It never goes in git: remote backend, encrypted, versions kept, few readers.
- Two applies together ruin it: always a lock. On S3 `use_lockfile = true` (1.10+ in both); `dynamodb_table` is the old way, deprecated in Terraform 1.11.
- `terraform_remote_state` gives the reader the whole state of the other. Better publish the few values needed in a parameter store, or look them up with a data source.
- The file of the plan has secrets in it too: as an artifact of CI, short life and few readers.
- OpenTofu can encrypt state and plan by itself (`encryption` block, 1.7+). Terraform cannot read such a state.
- Before a delicate operation, `state pull > backup.tfstate`, kept as a secret.

## Variables, types, checks
kind: types
when: object(, optional(, validation, precondition, postcondition, check, nullable, any, default, try(, can(, sensitive
```hcl
variable "subnets" {
  type = map(object({ cidr = string, public = optional(bool, false) }))
  validation {
    condition     = alltrue([for s in var.subnets : can(cidrhost(s.cidr, 0))])
    error_message = "Every cidr must be a valid block."
  }
}
```
- A full type, never `any`: a wrong field name is then an error. But fields that an `object` type does not name are dropped without a word.
- `nullable = false` if `null` must not take the place of the default. A `validation` can look at other variables from Terraform 1.9.
- `precondition` stops before a change, `postcondition` after it; a `check` block only warns.
- `try(a.b.c, null)` hides also a mistake in the name. `lookup(m, k)` without a default is `m[k]`.
- `merge` replaces whole inner objects, it does not go down into them.
- Outputs carry `sensitive = true` when they come from something secret; describe variables and outputs, because a module is read there.

## Secrets and permissions
kind: security
when: password, secret, token, sensitive, ephemeral, write-only, _wo, random_password, 0.0.0.0/0, iam_policy, Principal, access_key, external
- `sensitive = true` hides the value on the screen, not in the state. A password that must not remain: `ephemeral` resources and arguments ending in `_wo` with their `_wo_version` (Terraform 1.11+, OpenTofu 1.11+, and a provider that has them), or let the cloud make it (`manage_master_user_password` in RDS).
- `random_password` leaves the password in the state.
- No keys in `provider` or in `.tfvars` in git: short credentials of the pipeline through OIDC, one role for the plan, which reads, and one for the apply.
- A plan runs code: `external` data sources, providers and modules of the branch. Do not run it with real credentials on pull requests of strangers.
- To look for in the code: `cidr_blocks = ["0.0.0.0/0"]` on doors other than 80 and 443, `"Action": "*"`, `"Principal": "*"`, public buckets, disks without encryption, `publicly_accessible = true`.
- OIDC roles: the condition on `sub` names the repository and the branch, not `repo:org/*`.
- `trivy config .` or `checkov -d .` in CI; exceptions one by one, with the reason beside the resource.

## Versions, modules, tests
kind: tooling
when: required_version, required_providers, .terraform.lock.hcl, tftest.hcl, mock_provider, tflint, init -upgrade, ref=
- `.terraform.lock.hcl` goes in git. With several systems: `providers lock -platform=linux_amd64 -platform=darwin_arm64`, or the CI refuses the hashes.
- Versions: `version = "~> 6.2"` in the root, wide ranges (`>= 6.0, < 7.0`) in modules. A module from git with `?ref=` and the hash of the commit: a tag can be moved.
- `init -upgrade` in a change of its own, with its plan read.
- Checks in order: `fmt -check -recursive`, `init -backend=false`, `validate`, `tflint`, then the plan. `validate` does not know whether a value is good for the cloud.
- `terraform test` (1.6+ in both) reads `*.tftest.hcl`: `command = plan` creates nothing, `expect_failures = [var.subnets]` proves a validation, `mock_provider` (1.7+, OpenTofu 1.8+) avoids credentials. Without `command` a `run` applies for real, and costs.

## Terraform or OpenTofu
kind: versions
when: tofu, opentofu, .tofu, enabled, terraform query, action, stacks, hcp, cloud, winrm
- Only in OpenTofu: encryption of the state (1.7), `.tofu` files that win over the `.tf` of the same name (1.8), `for_each` on a provider and `-exclude` (1.9), `lifecycle { enabled = … }` (1.11), `prevent_destroy` with variables (1.12).
- Only in Terraform: `query` and `list` blocks, `action` blocks (1.14), stacks, policies (`-policies`, 1.17), `-minimal-refresh` (1.17).
- In both, at different times: variables in the `source` of a module (OpenTofu 1.8, Terraform 1.15), `lifecycle { destroy = false }` (OpenTofu 1.12, Terraform 1.16).
- A state written by a newer version is not read by an older one: everybody moves together, CI first.
- A module for both keeps to what was in 1.5, or puts the rest in a `.tofu` file.
- OpenTofu 1.13 has no `winrm` connections, and `base64gzip` gives other bytes than before: resources that hold them show a change.
