---
title: Costs and limits of models
about: Calls to a model that anybody can multiply: money, time and queues, how to limit them for each person, and how to prove that the limit holds.
group: ai
cwe: 770, 400, 799, 835
owasp: LLM06:2026, API4:2023, ASI08, A06:2025
checked: 2026-12
---
An ordinary request costs nothing measurable. A request to a model costs money and seconds, and the cost is decided by who writes the text.
A form without limits is a way of spending somebody else's money, or of keeping the service busy with ten people.

## What goes wrong
kind: danger
- The bill: a script calls a free endpoint all night. The limit of requests per minute does not see it, because each request is a hundred times larger than usual.
- The proxy for free: the endpoint accepts any text and any model, and somebody uses it in place of a key of their own.
- The loop: an agent that corrects its own error for ever, two agents that answer each other, a retry of a retry. Ten steps with a context that grows cost far more than ten times the first.
- The queue: requests of minutes occupy connections, workers and the quota with the supplier: the paying customer gets a 429 because of the free one.
- Extraction: thousands of well chosen questions copy the behaviour of a model, or draw out the documents of its index.
- Severity: high if it can be reached without signing in and the spending has no ceiling; medium with an account and a limit; it is also a fault of availability.

## How to recognise it in the code
kind: signs
when: max_tokens, max_output_tokens, maxOutputTokens, max_completion_tokens, num_predict, maxSteps, max_iterations, recursion_limit, stopWhen, messages.create, chat.completions, responses.create, generateText, streamText, generate_content, embeddings.create, max_retries, maxRetries, backoff, model: req.body, stream: true
- `model`, `max_tokens`, `messages` or `tools` copied from the body of the request into the call.
- No maximum of the output, or no length checked on the text, on the files, on the number of images before the call.
- A `while` around model and tools with the only exit “when it has finished”.
- Retries of the library, of your own code and of the queue, one inside the other: 3 × 3 × 3 is twenty-seven calls for one error.
- Endpoints of generation without an account, or limited only by address and only by number.
- A stream that goes on when the browser has gone away; a request without a time limit.
- The key of the supplier in the code of the page or of the app: it is public.
- No record of the `usage` returned, so nobody can say who spent.

## The safe way
kind: safe
when: quota, budget, rate limit, max tokens, token usage, AbortController, concurrency, semaphore, spend, billing, llm, retry-after
- The server decides model, maximum of the output, tools. The client sends its text and, at most, a choice among names of a list.
- Measure before calling: characters or tokens of the input, pages, seconds of audio, size of images. Too long: refuse with a clear message, do not cut in silence.
- Quotas in tokens or in money, for person, for organisation and for the whole service, by day and by month. Reserve before the call the most it can cost, and correct afterwards with the `usage` that comes back: otherwise a hundred requests together all pass the check.
- A ceiling also at the supplier, with a key of its own for each environment and each product, and an alarm at half and at 80 per cent.
- How many at the same time for each person, not only how many in a minute. A queue with a maximum length: when it is full, say so at once.
- Agents: maximum of steps, of time, of money for the task, and a stop when the same call with the same arguments comes back three times. When it stops it says how far it got.
- Retries in one place only, for 429 and 5xx (some suppliers use 529 when overloaded), with growing waits, a random part and respect for `retry-after`. Never for a 400.
- Whoever leaves cancels: the interruption goes as far as the call to the supplier.
- Cache of equal answers only where the answer does not depend on the person.
- For trials without an account: a number of attempts for browser and address, and a small global ceiling that closes the free part before the paid one.

### for: javascript, typescript
```ts
const res = await quota.reserve(user.id, estimate(text) + MAX_OUTPUT);       // atomic: refuses if it does not fit
if (!res.ok) return reply.code(429).header('retry-after', res.seconds).send({ error: 'quota' });
let used = res.reserved;                                                     // no answer: count the whole reservation
try {
  const signal = AbortSignal.any([clientGone, AbortSignal.timeout(60_000)]);
  const out = await callModel({ model: MODELS[plan], maxOutput: MAX_OUTPUT, text }, { signal });
  used = out.inputTokens + out.outputTokens;
  return out.text;
} finally { await quota.settle(res.id, used); }
```
`AbortSignal.any` needs Node 20.3+.

### for: python
`async with asyncio.timeout(60):` (3.11+) around the call and `asyncio.Semaphore` for each person. Set `max_retries` of the library to 0 when a queue already tries again. LangGraph: `recursion_limit` in the configuration of the call.

### for: java, kotlin, csharp, go, php, ruby
The reservation in Redis with a script, or in the database with one statement: `UPDATE quota SET used = used + :n WHERE user_id = :u AND used + :n <= max`, then look at how many rows changed. Pass on the cancellation: `context.Context` in Go, `CancellationToken` in C# (`HttpContext.RequestAborted`), cancellation of the coroutine in Kotlin.

## How to prove it
kind: check
- With a fake model that returns a fixed `usage`: a hundred requests at the same moment with quota for ten: ten pass, ninety receive 429, and the count is exact.
- A body with `model`, `max_tokens` and `tools` chosen by the client: they are ignored or refused.
- A text one character longer than the limit: refused before the model is called (the fake counts its calls).
- A fake model that always asks for the same tool: the agent stops at the number written in the configuration, and says so.
- Close the connection half way: the fake sees the cancellation within a second.
- A fake supplier that always answers 529: count the total number of attempts, all the layers included.
- From the records answer: which ten people spent most yesterday.

## What looks like it and is not
kind: not
- A model on the same machine used by one person: there is no bill. Limits of time and of steps are still needed, for the machine.
- Nightly jobs written by the team, with a known number of items: a global ceiling is enough.
- A high maximum of the output for a long task inside a quota: the quota is the wall, not the single number.
