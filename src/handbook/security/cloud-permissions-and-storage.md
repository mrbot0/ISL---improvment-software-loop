---
title: Cloud permissions and storage
about: Roles and policies that give too much, trust given to anybody, public buckets, links that let in, metadata of the machine, rules of Firebase.
group: platform
cwe: 732, 284, 269, 441, 1220
owasp: A01:2025, A02:2025
checked: 2026-12
---
In the cloud the wall is not the network, it is the policy: a text of a few lines that says who may do what on which thing. An
asterisk put there to make an error go away is worth as much as a password on a sheet of paper.

## What goes wrong
kind: danger
- A role with `*` on everything given to a function: a hole in that function, or its key, is the whole account.
- Trust given to too many: any repository of an organisation, any account, any user of Google can take the role.
- A folder public by mistake: documents of customers indexed by search engines. One where anybody writes: files served from your domain.
- A program that fetches addresses given by users is made to read the metadata of the machine, and gives out its temporary credentials.
- A service of the cloud with rights over your data is used by the account of another as an intermediary.
- Severity: critical for public data of customers, writing open to all, and roles of administrator that can be taken from outside; high for wide roles of a service in use; medium for the same without a known way in.

## How to recognise it in the code
kind: signs
when: "Action": "*", "Resource": "*", "Principal": "*", iam:PassRole, sts:AssumeRole, AdministratorAccess, PowerUserAccess, PolicyStatement, addToRolePolicy, grantAdmin, allUsers, allAuthenticatedUsers, roles/owner, roles/editor, public-read, putBucketPolicy, getSignedUrl, generate_presigned_url, createPresignedPost, generate_blob_sas, SharedAccessSignature, allowBlobPublicAccess, BlockPublicAcls, 169.254.169.254, allow read, service_role, AuthType: NONE, http_tokens
- `s3:*`, `dynamodb:*`, `Resource: "*"`; `NotAction` with `Allow`, which gives all the rest, also what will be invented.
- Rights that raise: `iam:PassRole` on all roles, `iam:CreatePolicyVersion`, `iam:AttachRolePolicy`, `lambda:UpdateFunctionCode`; on Google `iam.serviceAccounts.actAs` and `getAccessToken`; on Azure `Owner`, `User Access Administrator`.
- Trust: `Principal: "*"` or `AWS: "*"` without a condition; OpenID Connect of a pipeline with `sub` missing or `repo:company/*`; a third party without `ExternalId`; a service without `aws:SourceArn` or `aws:SourceAccount`.
- Google: `allAuthenticatedUsers` means anybody with a Google account. The default service account of Compute with the role Editor. Keys in JSON of service accounts.
- Azure: SAS signed with the key of the account, valid for years, on the whole container.
- Links signed for days, with the name of the object taken from the request, without a limit on size and type.
- Firebase: `allow read, write: if true` or `if request.auth != null` for data of single persons. Supabase: table without row level security, key `service_role` in the page.
- Functions with a public address and no sign-in; queues and topics open to every account.

## Who may do what
kind: safe
when: iam, role, policy, permission, principal, action, resource, condition, assume, service account, managed identity, oidc
- One role for each program and environment. Actions one by one, on the resource with its name, with conditions (`aws:ResourceTag`, prefix, network).
- Begin from nothing and add what fails; then compare with what is really used (Access Analyzer, Policy Analyzer, access reviews) and take away.
- Administration of the permissions apart from the rest, with a ceiling (`permissions boundary`, organisation policies) and a second person who approves.
- `iam:PassRole` only on the roles that serve, with `iam:PassedToService`.
- No permanent keys: role of the machine, workload identity, OpenID Connect for the pipelines with the exact condition: `repo:company/shop:environment:production`.
- For services that act for you: `aws:SourceArn` with the exact resource. For third parties: an `ExternalId` given by them and different for each customer.
- Account, project or subscription separate for production, trials and copies: it is the best wall there is.
- Metadata of the machine: only with a session token (`http_tokens = "required"` on AWS), one hop.
- Record of every call in an account that who administers cannot erase; alarms on new keys, changed policies, public things.

## Files and links
kind: safe
when: bucket, s3, blob, gcs, storage, presigned, signed url, sas, upload, download, acl, public, cdn, firebase, supabase
- Public access closed at the level of the account: Block Public Access, `publicAccessPrevention: enforced` with uniform access, `allowBlobPublicAccess: false`. What must be public goes through a CDN from a separate bucket.
- The name of the object is decided by the server (`tenant/uuid`) after having checked who asks. Not the name of the file of the user, which goes in a column.
- Signed links: minutes, one object, one method. Whoever has the link has the file: do not write it in the log, do not send it to analytics.
- Upload: a signed `PUT` cannot limit the size; use the signed form (`content-length-range`, fixed type and key) and a separate area for what was not checked yet.
- Files of users served from another domain, with `Content-Disposition: attachment` and `nosniff`: a page of HTML in the bucket would otherwise run on your domain.
- Versions and locks against deletion for what cannot be lost, a rule that empties the rest.
- When a bucket is deleted, delete first the records of DNS and the references in the code: its name can be taken by others. `ExpectedBucketOwner` in the calls that matter.
- Firebase and Supabase: the page speaks directly with the database, so the rules are the only server. Compare the owner of the row, and validate the shape of what is written.

### for: javascript, typescript
```js
const { url, fields } = await createPresignedPost(s3, { Bucket, Key: `${tenant}/${randomUUID()}`, Expires: 300,
  Conditions: [['content-length-range', 1, 10_000_000], ['eq', '$Content-Type', 'image/png']], Fields: { 'Content-Type': 'image/png' } });
```
`getSignedUrl(s3, new GetObjectCommand({ Bucket, Key, ResponseContentDisposition: 'attachment' }), { expiresIn: 300 })` for reading. CDK: `bucket.grantRead(fn)` instead of written policies, and look at what it produces with `cdk diff`.

### for: python
`s3.generate_presigned_post(Bucket, Key, Conditions=[["content-length-range", 1, 10_000_000]], ExpiresIn=300)`. Azure: `generate_blob_sas` with `user_delegation_key`, not with `account_key`. Google: `blob.generate_signed_url(version="v4", expiration=timedelta(minutes=5))`.

### for: terraform
`aws_iam_policy_document` with `actions` and `resources` written one by one; `aws_s3_bucket_public_access_block` with the four values true; in `metadata_options`, `http_tokens = "required"` and `http_put_response_hop_limit = 1`; on Google `google_storage_bucket_iam_member`, never `_iam_policy` by mistake: it replaces all the others.

### for: json, yaml
In a policy `Condition` with `StringEquals` for `token.actions.githubusercontent.com:sub` and `:aud`; `StringLike` only with the asterisk at the end of a part that nobody else can choose.

## How to prove it
kind: check
when: test, policy, iam, bucket, access
- With the credentials of the service call what it must not do: read the bucket of another, create a key, list the users. Refused. Then its ordinary work: it goes.
- `aws accessanalyzer validate-policy` and `check-no-public-access` in the pipeline; `aws iam simulate-principal-policy` for a single question.
- Without credentials: `curl` to the address of an object: 403. A signed link after its expiry, and with another name: 403.
- Upload one byte above the limit, and another type: refused by the storage and not by the page.
- Rules of Firebase with the emulator and its test library; Supabase with two users in a test: the second does not see the rows of the first.
- From another repository, or another branch, try to take the role of the pipeline: refused.

## What looks like it and is not
kind: not
- `Resource: "*"` for actions that have no resource (`ec2:DescribeInstances`, `s3:ListAllMyBuckets`), alone in their statement.
- A public bucket with the files of the site, if it holds only those and is written by the pipeline alone.
- `Principal: "*"` with a condition that restricts it (`aws:PrincipalOrgID`, a `SourceArn`).
- The key `anon` or `publishable` of Supabase and the configuration of Firebase in the page: public by design.
