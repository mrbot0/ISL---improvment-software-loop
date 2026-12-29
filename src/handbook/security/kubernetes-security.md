---
title: Kubernetes
about: Manifests and charts read with the eye of security: what a pod may do, roles that become administrator, secrets, network, admission.
group: platform
cwe: 250, 269, 284, 732, 1188
owasp: A02:2025, A01:2025
checked: 2026-12
---
Without instructions a cluster accepts everything: pods as `root`, a token of the API in each pod, all pods that speak to
all. Security is made of what you add, and of a door that refuses who forgets it.

## What goes wrong
kind: danger
- From a hole in one program one goes to the node (privileged pod, folder of the host), and from the node to the secrets of all the pods that run there.
- The token mounted in every pod speaks with the API: with a generous role a hole in a site becomes the control of the cluster.
- Some rights look small and are everything: creating pods in a namespace means using any of its identities and reading any of its secrets.
- `Secret` is base64, not encryption: who can read the object, the backup of etcd or the repository with the manifests reads the value.
- Without network rules the blog reaches the database of the invoices, and the address of the metadata of the cloud.
- Severity: critical for a privileged pod or a role of administrator in a program reachable from outside; high for wide roles and secrets in the repository; medium for missing limits and defaults not made explicit.

## How to recognise it in the code
kind: signs
when: apiVersion, kind: Deployment, kind: Pod, kind: Role, ClusterRole, ClusterRoleBinding, cluster-admin, serviceAccountName, automountServiceAccountToken, securityContext, privileged, runAsUser, runAsNonRoot, allowPrivilegeEscalation, hostPath, hostNetwork, hostPID, kind: Secret, stringData, NetworkPolicy, LoadBalancer, NodePort, ingress-nginx, helm, kustomize, tolerations
- No `securityContext`, `runAsUser: 0`, `privileged: true`, capabilities `SYS_ADMIN`, `NET_ADMIN`.
- `hostPath` (above all `/`, `/var/run`, `/var/lib/kubelet`), `hostNetwork`, `hostPID`, `hostIPC`.
- Roles with `*` in verbs, resources or groups; `cluster-admin` given to a program; a binding for `system:authenticated` or `system:serviceaccounts`.
- Verbs that raise: `escalate`, `bind`, `impersonate`; `create` on `pods`, `pods/exec`, `serviceaccounts/token`; `list` or `watch` on `secrets` (the answer has the contents); `get` on `nodes/proxy`.
- The service account `default` with rights, or a token of long life made as a `Secret`.
- `kind: Secret` with values in the repository; values in `ConfigMap`, in arguments, in the `values.yaml`.
- `image: …:latest`; no requests and limits; `Service` of type `LoadBalancer` for something internal.
- `ingress-nginx`: retired in March 2026, no more repairs. Volumes `gitRepo`: they no longer work from 1.36.

## The pod
kind: safe
when: securityContext, runAsNonRoot, seccompProfile, capabilities, hostUsers, readOnlyRootFilesystem, resources, image, digest
- Everything is written, also what looks like the default. The profile `restricted` asks for the first four; add the last two.
- User not `root`, no raising of rights, no capabilities, seccomp of the runtime, root file system only readable, no token if it does not speak to the API.
- `hostUsers: false` (stable in 1.36, Linux): `root` in the container is nobody on the node. An addition, not a reason to run as `root`.
- Requests and limits of memory for each container. Image by digest.
- The agents of nodes (logs, network, storage) that need more live in a namespace of their own.

### for: yaml
```yaml
spec:
  automountServiceAccountToken: false
  hostUsers: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: api
      image: registry.example.com/api@sha256:…
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: [ALL] }
      resources: { requests: { cpu: 100m, memory: 128Mi }, limits: { memory: 256Mi } }
```

## Roles, secrets, network
kind: safe
when: Role, RoleBinding, rbac, ServiceAccount, Secret, NetworkPolicy, namespace, admission, policy, gateway, ingress, etcd
- A service account for each program, `Role` in its namespace instead of `ClusterRole`, resources by name (`resourceNames`) when it reads one secret. Verbs one by one.
- For the cloud the workload identity, never a key in a `Secret`.
- Secrets: from an external manager (External Secrets, CSI driver), or encrypted in the repository (SOPS, Sealed Secrets). Encryption of etcd with a KMS. Mounted as files rather than variables: they are updated, and do not end in dumps.
- Network: in each namespace a rule that closes everything in and out, then one for each need, DNS included. Check that the network of the cluster applies them: some ignore them in silence.
- Close `169.254.169.254` to pods.
- Door: label `pod-security.kubernetes.io/enforce: restricted` on the namespaces, and rules in `ValidatingAdmissionPolicy` (1.30+), Kyverno or Gatekeeper for digest, registry, signature, limits.
- Traffic from outside: the Gateway API or a maintained controller, TLS, and one entry only. Panels of the cluster never public.
- A namespace separates names and roles, not strangers: customers who run their own code need separate nodes or clusters.

## How to prove it
kind: check
when: test, kubectl, policy, kubeconform, trivy
- `kubectl auth can-i --list --as=system:serviceaccount:shop:api -n shop`: the list is the one you expect. Ask also `create pods`, `get secrets`, `create pods/exec`: no.
- In a trial cluster (`kind`) apply a pod that is not in order, for example privileged: refused by the admission. If it is accepted the rule is only written.
- From a pod of another namespace connect to the database: time expired. From the right one: it answers. To the address of the metadata: closed.
- `helm template . | kubeconform -strict` for the form, `trivy config .` or `kube-linter lint .` for the rules, on what the chart produces and not on its sources.
- `kubectl diff` before applying, `kubectl rollout status` after: a container that is only readable fails at the first writing, better in the trial cluster.

## What looks like it and is not
kind: not
- Privileged pods of the network, of the storage and of the monitoring of the nodes: they need it. Check namespace, origin and version.
- Values in `stringData` in the manifests of a local trial environment.
- `readOnlyRootFilesystem` missing in a program that writes on its own disk by design: propose a volume, as low.
- No limit on the processor: often a choice, to avoid slowing down. The one on memory is needed.
