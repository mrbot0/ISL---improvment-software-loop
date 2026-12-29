---
title: Functions in the cloud: AWS Lambda, Cloud Run functions, Azure Functions
about: Functions that bear being repeated, answer in time, do not exhaust the database, and have only the rights they need.
uses: aws-lambda, @types/aws-lambda, aws-lambda-powertools, @aws-lambda-powertools/logger, aws_lambda_powertools, github.com/aws/aws-lambda-go, com.amazonaws:aws-lambda-java-core, Amazon.Lambda.Core, lambda_handler, lambda_runtime, serverless.yml, samconfig.toml, AWS::Serverless::Function, aws_lambda_function, chalice, mangum, @google-cloud/functions-framework, functions-framework, firebase-functions, firebase.json, @azure/functions, azure-functions, Microsoft.Azure.Functions.Worker, Microsoft.NET.Sdk.Functions, host.json, function_app.py
checked: 2026-12
versions: Lambda: nodejs24.x and python3.14 are current, nodejs20.x has been out of support since April 2026. Azure: runtime 4; the in-process model of .NET ended in November 2026; Linux Consumption ends in September 2028, its follower is Flex Consumption.
---
The program does not decide when it begins, how many copies of it run, nor when it is frozen. An event can arrive twice, an answer can
come too late for who was waiting, and what was in memory may still be there, or not.

## The same event, twice
kind: concurrency
when: handler, event, Records, idempotency, retry, MaximumRetryAttempts, dead letter, DLQ, on_failure, EventBridge, SNS, S3, Pub/Sub, onDocumentWritten, QueueTrigger, batchItemFailures, eventId, context.eventId
- Every source delivers at least once. The effect is made harmless with a unique key (identifier of the event, of the object, of the order) written together with the result. Reading first and writing after is not enough: two copies run together.
- Lambda called without waiting for an answer (S3, SNS, EventBridge) tries again twice by itself, then throws the event away: a destination `OnFailure` or a dead letter queue, with an alarm.
- From queues and streams a whole batch comes back for one error: answer with the list of those that failed (`batchItemFailures`), after having switched on `ReportBatchItemFailures`. In a stream one broken record stops the shard: `BisectBatchOnFunctionError`, a limit of attempts and of age.
- Google: the functions called by events do not try again unless it is asked; once it is on, they go on for a day: discard events that are too old, and do not raise an error for what will never pass.
- A function that writes in the same place that starts it (a bucket, a table) calls itself for ever: another bucket or prefix, or a check at the beginning. Put a limit on the number of copies and an alarm on the cost.
- Work of many steps with waits: Step Functions or durable functions, Durable Functions of Azure, Workflows. Not a function that sleeps.

## What stays between a call and the next
kind: resources
when: new Client, createClient, connection, Pool, global, cold start, init, warm, /tmp, context.callbackWaitsForEmptyEventLoop, SnapStart, provisioned, minInstances, lru_cache, module level
- Outside the handler: clients of the cloud, connections, configuration, compiled models. They are kept by the next calls of the same copy, and making them each time is the commonest slowness.
- Never outside the handler: the user, the request, results collected in a list. The next call, of another customer, finds them there.
- Work after the answer: Lambda freezes the process, Cloud Run gives almost no CPU. A promise without `await`, a thread, a sending of metrics left behind are lost, or go on in the middle of the next call. Wait for everything, or give it to a queue.
- `/tmp` lasts and fills: names that are unique, and delete. 512 MB by default in Lambda, up to 10 GB; on Google it is memory.
- One connection for each copy: a thousand copies are a thousand connections. A pool of size 1, a proxy (RDS Proxy, PgBouncer), and a limit on the copies.
- Kept connections grow old while the process is frozen: the first query after a pause can fail. Short idle time, and one attempt more.
- With SnapStart what was made at the start is copied in many machines: random seeds, identifiers and connections are made again after the restore.

## Time, memory and size
kind: performance
when: timeout, memorySize, MemorySize, Timeout, maxDuration, cold, bundle, esbuild, layer, payload, streamifyResponse, reservedConcurrentExecutions, concurrency, functionTimeout, getRemainingTimeInMillis
- The limit of who waits comes first: API Gateway about 29 seconds by default, Azure 230 seconds for an answer to HTTP whatever the plan. Beyond that: answer 202, work from a queue, and an address where the state can be read.
- Lambda: 15 minutes at most, 3 seconds if nobody sets it. A request and its answer 6 MB: for files a signed address of the storage.
- Limits of time of the calls inside are shorter than that of the function, or it is killed without a word in the logs. `context.getRemainingTimeInMillis()` to stop a cycle in time.
- In Lambda the CPU grows with the memory: 1769 MB are a whole one. More memory often costs the same and takes half the time: measure with three sizes.
- A slow first start: a small package (one file made by esbuild, without the tests and without the whole SDK), few imports at the top, no reading of ten secrets one after the other.
- Limit the copies (`ReservedConcurrentExecutions`, `maxInstances`) to what the database and the services behind can bear. In Lambda the account has one limit for all functions: one that grows takes it from the others.
- Google and Azure can serve several requests in the same copy: then variables of the module are shared by requests that run together.

## Input, output and errors
kind: errors
when: event.body, JSON.parse, isBase64Encoded, statusCode, APIGatewayProxyEvent, headers, queryStringParameters, httpTrigger, onRequest, onCall, raise, callback, context.log, errorMessage
- The event is input from outside, also when it comes from a queue of yours: a schema at the top of the handler. `event.body` is text, maybe in base64 (`isBase64Encoded`), maybe `null`.
- Two formats of API Gateway (1.0 and 2.0) have different fields for path, method and cookies: read the one that is configured.
- Raising an error means “try again” for a queue and 502 for HTTP. In HTTP catch at the edge and answer 400, 404 or 409 with a body; in a queue raise only for what can pass later.
- Do not mix `async` with `callback`: from Node 24 Lambda no longer accepts handlers with a callback.
- One line of JSON for each fact, with the identifier of the request and of the event. No whole event in the log: it carries tokens and personal data. Set how long the logs are kept, or they stay for ever.
- The logic lives in functions that know nothing of the cloud; the handler translates the event and the answer, in twenty lines.

## Rights and secrets
kind: security
when: iam, policy, Resource, Action, "*", role, environment, SecretsManager, ParameterStore, KeyVault, AuthType, FunctionUrl, allUsers, authLevel, anonymous, verify_jwt, invoker, vpc
- One role for each function, with actions and resources by name. `"Action": "*"`, `s3:*` or the default service account of Google (often an editor of the whole project) give to a fault of one function everything.
- Who can call it: a Function URL with `AuthType: NONE`, `allUsers` as invoker, `authLevel: 'anonymous'` are public addresses. A key of Azure Functions in the address is not a person.
- An address that receives calls from a service checks the signature; the function called by a bucket checks that the bucket is that one (`aws:SourceArn` in the permission).
- Secrets from the manager of the cloud, read at the start and kept for some minutes: in the variables of the environment whoever sees the configuration reads them. Never in the package.
- Names of files from an event (`object.key`) come from outside: decoded (`+` and `%20`), checked before becoming a path or a command.
- A public function without a limit of copies is an open bill: limit, quota for each client, alarm on the spending.

## Trying and releasing
kind: testing
when: sam local, serverless offline, functions-framework, func start, emulator, localstack, alias, CodeDeploy, canary, template.yaml, cdk, invoke, traffic
- Tests on the logic without the cloud; a few of the handler with true events saved in files, one for each source; then one call on a test environment made with the same template.
- Test the second delivery: the same event twice gives one effect. And the partial error: three records, one broken, only that one in the answer.
- The imitations on the computer do not check rights, limits and formats: those are seen only in the cloud.
- Everything in a template (SAM, CDK, Terraform, `serverless.yml`): what is changed by hand in the console is lost at the next release.
- Versions and aliases, with a small share of the traffic at first and going back by itself on an alarm. Messages already in the queue will meet the new code: it reads the old form too.
- Alarms on errors, on refused calls (throttles), on the age of the oldest message, on the dead letters: a function that is never called gives no errors.
