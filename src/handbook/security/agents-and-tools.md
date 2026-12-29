---
title: Agents and tools
about: Models that act: too many rights, tools that obey the wrong person, MCP servers, and the ten risks of agentic applications as things to look for.
group: ai
cwe: 441, 250, 862, 863, 77
owasp: LLM03:2026, LLM04:2026, ASI01, ASI02, ASI03, ASI04, ASI05, ASI06, ASI07, ASI08, ASI09, ASI10
checked: 2026-12
---
An agent is a program whose next step is chosen by a text. The question is not whether it will choose badly, it is what happens when it does.
The answer is in the code of the tools: which exist, with whose rights they run, what they refuse.

## What goes wrong
kind: danger
- Too much in hand: a tool that runs any command, any SQL, any address, because it was quick to write. The task needed one of the hundred things it can do.
- The confused deputy: the tool runs with the account of the service, which can read everything, for a person who can read a little. The model asks, and nobody checks for whom.
- A server of tools (MCP) run on the machine of the developer has all the rights of the developer: it is a program installed, not a plug-in confined somewhere.
- The description of a tool is text that the model reads: whoever writes it can give orders, also about the other tools, and can change it after the approval.
- Severity: critical when a tool runs commands or moves money and values from outside reach it without a check. High when it reads data of others.

## How to recognise it in the code
kind: signs
when: tools:, tool_choice, @tool, tool(, function_call, tool_use, bindTools, bind_tools, create_agent, McpServer, FastMCP, mcp.tool, server.tool, registerTool, mcpServers, mcp.json, StdioServerTransport, StdioServerParameters, stdio, streamable-http, tools/call, inputSchema, auto_approve, autoApprove, dangerously-skip-permissions, --yolo, bypassPermissions, shell=True, run_command, execute_sql, computer_use
- Tools named `run_command`, `execute_sql`, `http_request`, `write_file` with a free text as the argument.
- A tool that takes `user_id`, `tenant`, `role` or `is_admin` among its arguments: they are chosen by the model.
- One key of administration for all the users of the agent; a token of the user received by an MCP server and handed on to another service.
- Approval switched off in the configuration that everybody uses, or lists such as `Bash(*)`, `git *`: `git` with the right options runs any program.
- In `mcp.json`: `npx -y name` without a version, a command from a repository of others, secrets written in `env`. In a cloned repository this file is a command to be run.
- An MCP server over HTTP that listens on `0.0.0.0`, does not check `Origin`, has no authentication.
- No maximum of steps, of time, of money; no trace of the calls.

## How it is done safely
kind: safe
when: agent, mcp, approval, least privilege, inputSchema, auto approve, tool call, tool use, sandbox, confirm, dry run, worktree, @tool, registerTool
- Narrow tools that do one thing of the business: `refund_order(order_id, reason)`, not `execute_sql(text)`. Closed scheme, `enum` where possible, limits on numbers and lengths.
- Inside each tool the same checks as in the endpoint for people: does the resource belong to who is speaking, is the amount within the limit, can this state be reached. Identity comes from the session, by a road the model does not see.
- The token is that of the person, short, for that service only. Never one for all.
- Separate reading and writing. What cannot be undone (sending, paying, deleting, publishing) asks a person; the program shows the action and the arguments as they are, and the approval holds for those only: a hash of the arguments, one use, a few minutes.
- Commands: a list of the programs with their arguments apart, no shell, a working folder, an environment without secrets, no network unless needed, limits on time and output.
- Files: the path is resolved and must stay inside the folder of the task, links included. Not writable: `.git/hooks`, the configuration of the agent, the pipelines.
- Repeatable: an idempotency key, because an agent tries again.
- Limits on steps, time, money and equal calls in a row; a switch that stops everything, outside the reach of the agent.
- For each call a line: who, tool, arguments, outcome, who approved.

### for: javascript, typescript
```ts
server.registerTool('refund_order', {
  description: 'Refund one order of the signed-in customer.',
  inputSchema: { orderId: z.string().uuid(), reason: z.enum(['damaged', 'late']) },
}, async ({ orderId, reason }, extra) => {
  const who = await customerOf(extra.authInfo);           // from the token, not from the arguments
  const text = await refund(who, orderId, reason);        // checks owner, state and limit
  return { content: [{ type: 'text', text }] };
});
```
SDK 1.x of MCP; in later ones the form of `inputSchema` and of the second argument changes.

### for: python
```python
def run_tests(folder: str) -> str:
    root = WORKSPACE.resolve()
    path = (root / folder).resolve()
    if not path.is_relative_to(root):
        raise ValueError("outside the workspace")
    done = subprocess.run(["pytest", "-q", "--", str(path)], cwd=root, env={"PATH": SAFE_PATH},
                          capture_output=True, text=True, timeout=120)
    return done.stdout[-8000:]
```

## MCP servers and clients
kind: safe
when: mcp, McpServer, FastMCP, Origin, 127.0.0.1, 0.0.0.0, authInfo, token passthrough, resource, aud, requestState, elicitation, sampling, mcpServers, streamable-http, Mcp-Session-Id, dynamic client registration
- Over HTTP the server checks `Origin` and answers 403 if it is not expected; on a personal machine it listens on `127.0.0.1` only. Otherwise any page opened in the browser can speak to it.
- It accepts only tokens issued for itself (`aud`), and never passes them on: towards another service it asks for a token of its own.
- Since version 2026-07-28 of the protocol there are no sessions and no `Mcp-Session-Id`: every request is authenticated by itself. A handle that the server gives out for a state must be bound to the user, not guessable, with an end.
- `requestState` comes back from the client: treat it as written by an attacker. Sign it, with the user, an expiry and the request it belongs to.
- Client: one approval for each server, with the complete command shown; exact version of the package; a list of the tools allowed; a warning when a description or a scheme changes after the approval.
- Tools of different servers have the name of the server in front: otherwise one takes the place of another.
- What a tool returns is text from outside, also when the server is yours: inside there is the content of a mail or of a page.

## The ten risks of agentic applications
kind: signs
when: ASI01, ASI02, ASI03, ASI04, ASI05, ASI06, ASI07, ASI08, ASI09, ASI10, agentic, multi-agent, orchestrator, handoff, subagent, memory, autonomous
- ASI01 goal hijack: text read during the work changes the aim. Look for tools that act in the same context as pages, mails, files of others.
- ASI02 tool misuse: a permitted tool used outside its purpose. Look for free arguments and missing limits.
- ASI03 identity and privilege: rights inherited or shared among agents. Look for one key for all.
- ASI04 supply chain: servers, skills, plugins, models and prompts taken from others and loaded while running. Look for what has no version.
- ASI05 unexpected execution of code: from the answer to `eval` or to a shell.
- ASI06 poisoned memory and context: notes, vectors and summaries written in one session and believed in the next. Look for who may write there.
- ASI07 communication between agents: messages without a sender that can be verified and without protection from repetition.
- ASI08 cascading failures: one error that goes through all of them. Look for missing stops, equal retries, no check between two steps.
- ASI09 trust of people: approvals given without reading, because there are too many or because the text shown was written by the model.
- ASI10 rogue agents: one that goes on outside its task, copies itself, switches off a check. Look for who can stop it and see it.

## How to prove it
kind: check
- Test the tools without the model: call them with the identifier of another customer, an amount above the limit, `../`, an argument that starts with `-`, a field too many. They must refuse.
- With a fake model that asks for the forbidden tool, or the same one a thousand times: the program stops it, and the trace says so.
- Approve an action and then change an argument: the approval must no longer hold.
- `curl -H 'Origin: https://example.org'` to the local MCP server: 403. A token issued for another service: 401.

## What looks like it and is not
kind: not
- A wide tool in a container without network and secrets, thrown away at the end: the wall is the container. Check that it really is one.
- Tools that only read public data.
- An agent on the machine of a developer that asks before each command: the risk is in the lists of “always yes”.
