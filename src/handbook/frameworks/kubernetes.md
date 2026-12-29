---
title: Kubernetes and Helm
about: Probes, memory and CPU, releases without errors, closing in time, configuration, security of the pod, Helm charts.
uses: kubernetes, k8s, kubectl, helm, Chart.yaml, values.yaml, kustomize, kustomization.yaml, deployment.yaml, @kubernetes/client-node, k8s.io/client-go, k8s.io/api, sigs.k8s.io/controller-runtime, io.fabric8, io.kubernetes, KubernetesClient, kube, argocd, argo-cd, fluxcd, skaffold.yaml, helmfile.yaml, minikube, k3s, openshift
checked: 2026-12
versions: Kubernetes 1.38 is the newest (December 2026), 1.36 to 1.38 have support, 1.35 until February 2027. Helm 4 is the newest, charts with apiVersion v2 work in 3 and 4.
---
Pods are thrown away and made again at any moment: a release, a full node, a failed probe. A manifest that is accepted is not
yet right: most faults (no limits, wrong probes, errors at every release) give no message.

## Probes
kind: errors
when: livenessProbe, readinessProbe, startupProbe, httpGet, periodSeconds, failureThreshold, initialDelaySeconds, timeoutSeconds, CrashLoopBackOff, healthz
- Readiness: “can it receive requests now?”. If it fails, the pod gets no more traffic. Liveness: “must it be restarted?”. If it fails, the container is killed.
- Liveness must not look at the database or at other services: when these are down all the pods restart together and make it worse. It checks only that the process answers.
- Readiness that fails on all the pods because of a shared service takes the whole Service away: include only what is needed by every request.
- A slow start needs a `startupProbe` (`failureThreshold: 30`, `periodSeconds: 5`), not a long `initialDelaySeconds`. While it runs, the others wait.
- `timeoutSeconds` is 1 by default: under load a probe that takes 1.2 seconds kills healthy pods.
- `CrashLoopBackOff`: `kubectl logs POD --previous` and `kubectl describe pod POD` (exit code, `OOMKilled`, events). 137 is killed, often for memory.

## Memory and CPU
kind: resources
when: resources, requests, limits, OOMKilled, cpu:, memory:, HorizontalPodAutoscaler, autoscaling, LimitRange, evicted, ephemeral-storage
- `requests` decide where the pod goes and what it is sure to have; without them it is the first to be thrown out. Always write both for memory, with equal values: beyond the limit the process is killed.
- CPU beyond the limit is slowed down, not killed: long answers with a low mean of CPU. Many leave the CPU limit out and set right `requests`.
- The program must know its limit: Node `--max-old-space-size` at about 75% of it, Java `-XX:MaxRAMPercentage=75`, Go `GOMEMLIMIT`.
- Autoscaling on CPU counts percentages of the `requests`: without requests it does nothing. Do not write `replicas` in the manifest together with an autoscaler: each apply puts the number back.
- More pods are more connections to the database: maximum replicas × size of the pool.
- Files written in the container stay on the disk of the node: a limit for `ephemeral-storage`, `emptyDir` with `sizeLimit`.

## Releases and closing without errors
kind: concurrency
when: Deployment, strategy, RollingUpdate, maxUnavailable, maxSurge, terminationGracePeriodSeconds, preStop, SIGTERM, PodDisruptionBudget, replicas, topologySpreadConstraints, rollout
- At closing the pod receives `SIGTERM` while the addresses are still being removed: for some seconds new requests arrive. `preStop: { sleep: { seconds: 5 } }` (1.30+; before, `exec` with `sleep`), then the program stops accepting, finishes, and exits before `terminationGracePeriodSeconds` (30).
- The process must be the first in the container and receive the signal: `CMD ["node", "server.js"]`, not `CMD npm start` nor a shell without `exec`.
- `maxUnavailable: 0`, `maxSurge: 1` and a true readiness probe: otherwise the new version takes traffic before it is ready.
- During a release old and new run together: the change of the database must suit both.
- Migrations: a Job before the release, not in the start of each pod, where many run together.
- Two replicas at least, spread with `topologySpreadConstraints`, and a `PodDisruptionBudget`. With `minAvailable` equal to the replicas a node can no longer be emptied.
- `kubectl rollout status deployment/x --timeout=5m` in the pipeline: `apply` answers before the pods are up.

## Images, configuration, volumes
kind: data
when: image:, imagePullPolicy, ConfigMap, Secret, envFrom, secretKeyRef, configMapKeyRef, latest, PersistentVolumeClaim, StatefulSet, subPath, volumeMounts, ReadWriteOnce
- Never `latest`: a version, better with the digest (`@sha256:...`). With the same name a node can keep the old image.
- Pods do not restart when a ConfigMap changes: variables stay the same, mounted files change after about a minute, never with `subPath`. Put a hash of the content in an annotation of the pod, or in the name (`configMapGenerator` of kustomize).
- A Secret is base64, not encrypted: not in git. External Secrets, Sealed Secrets or SOPS, and encryption at rest in the cluster.
- Quote values that look like something else: `"true"`, `"8080"`, `"1e3"`. An `env` must be text.
- A Service named `redis` makes variables such as `REDIS_PORT=tcp://...` in the pods, which can cover those of the program: `enableServiceLinks: false`.
- `ReadWriteOnce` is for one node: a Deployment with two replicas stays blocked, and a rolling release too (`strategy: Recreate`, or a StatefulSet).
- A database in the cluster needs an operator and tested copies; deleting the claim usually deletes the data.

## Network
kind: web
when: Service, Ingress, Gateway, HTTPRoute, NetworkPolicy, targetPort, selector, ClusterIP, LoadBalancer, ingress-nginx, externalIPs, dnsPolicy
- A Service that finds nobody: `kubectl get endpointslices -l kubernetes.io/service-name=x`. Usually the `selector` does not match the labels of the pod, or the program listens on `127.0.0.1` instead of `0.0.0.0`.
- ingress-nginx is retired since March 2026 and gets no corrections: Gateway API (`Gateway`, `HTTPRoute`) with a controller that is maintained.
- A Service divides connections, not requests: with gRPC, HTTP/2 and keep-alive all go to one pod. Balancing in the client or in a proxy.
- Without a `NetworkPolicy` every pod speaks to every other. Start with one that refuses everything in the namespace, then open, DNS included. It has effect only if the network plugin applies it.
- `externalIPs` in a Service is on the way out (deprecated in 1.36).
- Names outside the cluster are tried first with all the suffixes (`ndots:5`): a final dot, or `ndots: 1`, for programs that call many.

## Security of the pod
kind: security
when: securityContext, runAsNonRoot, privileged, hostPath, serviceAccountName, ClusterRole, RoleBinding, automountServiceAccountToken, capabilities, readOnlyRootFilesystem, pod-security
- For every container: `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, `capabilities: { drop: ["ALL"] }`, `seccompProfile: { type: RuntimeDefault }`.
- On the namespace the label `pod-security.kubernetes.io/enforce: restricted` refuses the others.
- `privileged`, `hostPath`, `hostNetwork` and the socket of the container engine give the whole node.
- `automountServiceAccountToken: false` where the program does not call the API. Otherwise its own ServiceAccount, with a Role for the namespace and named verbs and resources. No `*`, no `cluster-admin`. Who can create pods or read secrets in a namespace has everything that is there.
- For the services of the cloud the identity of the workload (IRSA or Pod Identity, Workload Identity), not keys in a Secret.

## Jobs
kind: pitfalls
when: CronJob, Job, concurrencyPolicy, backoffLimit, activeDeadlineSeconds, ttlSecondsAfterFinished, schedule, restartPolicy
- `concurrencyPolicy: Forbid` if two runs must not cross (the default allows them), `timeZone: "Europe/Rome"`, `activeDeadlineSeconds` against those that never end.
- A CronJob can run twice or skip a time: the work must bear both.
- `backoffLimit` is 6 by default, with growing pauses. `restartPolicy: Never` keeps the pods that failed, with their logs.
- `ttlSecondsAfterFinished` or the finished ones pile up.
- A second container that never ends keeps the Job open: make it an `initContainer` with `restartPolicy: Always` (1.29+).

## Helm and checks
kind: tooling
when: helm, templates, {{ .Values, _helpers.tpl, include, toYaml, nindent, helm upgrade, --atomic, hooks, Chart.lock, kubeconform, dry-run
- `helm upgrade --install x ./chart --rollback-on-failure --timeout 5m` (Helm 4; in Helm 3 `--atomic`). Without it a failed release stays half done.
- `{{ .Values.x | quote }}` for text, `{{- toYaml .Values.resources | nindent 12 }}` for blocks, `required "x is needed" .Values.x` for what cannot be missing, `values.schema.json` for the form.
- `default true .Values.enabled` turns `false` into `true`, because `false` counts as empty. Write the default in `values.yaml`.
- `selector.matchLabels` of a Deployment cannot change: no version of the chart in it, or the next release fails.
- Files in `crds/` are installed once and never updated.
- `randAlphaNum` in a template makes a new password at each release: use `lookup`, or a secret from outside.
- Helm 4 applies on the server for new releases: a field changed by others with the same method gives a conflict, not a silent overwrite.
- Before applying: `helm template . | kubeconform -strict`, `kubectl diff`, `kubectl apply --dry-run=server`. A misspelled field is found only by a strict check.
- Changes made by hand with `kubectl edit` are lost at the next release: change the source.
