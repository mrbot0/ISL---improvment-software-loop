import http from 'node:http';

/**
 * A model server on this machine that answers what the test tells it to, and keeps every request.
 *
 * `answer(request)` returns the text of the reply, or `{ content, toolCalls }`. Throwing makes the
 * server refuse the call with a 400, which ISL does not retry; an error with `gone` cuts the line instead, as when
 * the model server dies. `embedding(text)` returns a vector.
 *
 * Start it BEFORE importing anything from src/: the address is read when the configuration loads.
 */
export async function startFakeModel({ answer = () => '{}', embedding = () => [1, 0, 0] } = {}) {
  const model = { requests: [], embedded: [], answer, embedding };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      try {
        if (req.url === '/api/show') return res.end('{}');
        const request = JSON.parse(body);
        if (req.url === '/api/embeddings') {
          model.embedded.push(request.prompt);
          return res.end(JSON.stringify({ embedding: await model.embedding(request.prompt) }));
        }
        if (req.url === '/api/embed') { // one after the other, as they would be asked one at a time
          const embeddings = [];
          for (const text of request.input) { model.embedded.push(text); embeddings.push(await model.embedding(text)); }
          return res.end(JSON.stringify({ embeddings }));
        }
        model.requests.push(request);
        const reply = await model.answer(request);
        const message = typeof reply === 'string'
          ? { content: reply }
          : { content: reply.content ?? '', tool_calls: (reply.toolCalls ?? []).map((c) => ({ function: { name: c.name, arguments: c.args ?? {} } })) };
        return res.end(`${JSON.stringify({ message, done: true, prompt_eval_count: 1, eval_count: 1 })}\n`);
      } catch (err) {
        if (err.gone) return req.socket.destroy();
        res.statusCode = 400;
        return res.end(err.message);
      }
    });
  });
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  process.env.OLLAMA_HOST = `http://127.0.0.1:${server.address().port}`;
  process.env.ISL_LLM_PROVIDER = 'ollama';
  model.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return model;
}

/** Everything a request said to the model, as one text. */
export const promptOf = (request) => request.messages.map((m) => m.content).join('\n');
