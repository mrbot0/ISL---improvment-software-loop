---
title: Retrieval and training data
about: Search by meaning, embeddings, memories and fine-tuning: documents of others that come out, poisoned documents, models loaded from strangers.
group: ai
cwe: 862, 863, 349, 502, 200
owasp: LLM02:2026, LLM05:2026, LLM09:2026, LLM04:2026, ASI06
checked: 2026-12
---
An index for a model is a copy of the documents without their permissions, unless somebody put them there. And everything that goes into the
index, into the memory or into the training is believed later, by a program that does not remember where it came from.

## What goes wrong
kind: danger
- Whoever asks gets passages of documents they may not open: the search runs on everything, and the answer quotes salaries, contracts, tickets of another customer.
- The filter done afterwards, on the results or by asking the model “do not use reserved documents”, comes too late: the text is already in the context.
- Whoever can write one document (a ticket, a page of the wiki, a review, a profile) writes to all those who will ask about that subject: false facts, or orders to the model.
- A vector is not anonymous: from an embedding a good part of the text can be rebuilt. An index stolen is the documents stolen.
- A model trained on data of customers can repeat them, to anybody, and one person cannot be taken out of it afterwards without training again.
- A file of a model can contain code that runs when it is loaded.
- Severity: critical if an ordinary question brings out data of another tenant; high for the poisoning of a source that many use.

## How to recognise it in the code
kind: signs
when: similarity_search, as_retriever, as_query_engine, VectorStoreIndex, vectorstore, embedding, embeddings.create, embed_query, pgvector, <=>, <->, pinecone, qdrant, weaviate, chroma, chromadb, milvus, faiss, top_k, semantic_cache, torch.load, pickle.load, joblib.load, from_pretrained, trust_remote_code, hf_hub_download, load_dataset, fine_tuning, fine-tune, add_documents
- `similarity_search(question, k=5)` without a filter on tenant or on permissions; the filter present in one function and missing in the one for the export or for the suggestions.
- `tenant_id` or `namespace` taken from the request or from the arguments chosen by the model, and not from the session.
- The metadata of permission written at the moment of the indexing and never again: whoever was removed from the project still finds everything.
- A cache by similarity shared among users: the question of one gives the answer prepared for another.
- Documents deleted or made reserved in the source and left in the index, in the cache, in the conversations.
- Indexing of sources that anybody can write (mail, public pages, comments) together with the official ones, with no mark of the origin.
- `torch.load` without `weights_only=True`, `pickle.load`, `joblib.load` on files downloaded; `from_pretrained(…, trust_remote_code=True)`; a model or a dataset taken by name, without a revision.
- Conversations of customers that go into the material for the training without a choice, a cleaning, an end date.

## The safe way
kind: safe
when: rag, retriever, retrieval, embedding, vector, similarity, chunk, acl, tenant, row level security, citation, reindex, safetensors, weights_only, dataset, fine-tuning
- The permission is a condition of the search, inside the query, with values from the session. A document that may not be read does not enter the candidates.
- One index or one partition for each tenant when customers must not mix: a filter forgotten then finds nothing instead of everything.
- Before putting a passage in the context, check again with the system that owns the document whether this person may open it now. It costs one query and covers the delays of the index.
- Each passage carries with it: document, version, owner, origin, date of indexing, level of trust. The answer quotes the source, and readers open it with their own rights.
- Few hands may write in the index. Sources open to all go in a separate one, with less weight, and their text does not reach a model that has tools that act.
- Deletion and change of permission of a document start the update of index, cache and memory: an event, not a job once a month.
- The index has the same protection as the originals: encryption, backups, access, retention.
- Memory of an agent: kept for each user, visible to that user, with a way to correct it and an end. What comes from a page of strangers is not saved as a rule.
- Training: a list of the sources with the licence and the consent, the exact version of the data, personal data removed before. A test with known phrases, inserted on purpose, tells whether the model repeats them.
- Models and datasets: from a known author, fixed to a commit, in a format without code (`safetensors`, GGUF, ONNX), with the hash checked, opened the first time where there are no secrets.

### for: python
```python
rows = conn.execute(
    """SELECT doc_id, body FROM chunks
       WHERE tenant_id = %s AND acl && %s::text[]
       ORDER BY embedding <=> %s::vector LIMIT 8""",
    (session.tenant_id, session.groups, question_vector),
).fetchall()
model = AutoModel.from_pretrained("org/name", revision="<commit>", trust_remote_code=False, use_safetensors=True)
state = torch.load(path, weights_only=True)
```
`weights_only=True` is the default since PyTorch 2.6: write it anyway if the project accepts older ones. `faiss` keeps no permissions: filter with the list of the identifiers allowed, or use a separate index.

### for: sql, plsql, tsql
```sql
ALTER TABLE chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE chunks FORCE ROW LEVEL SECURITY;
CREATE POLICY of_tenant ON chunks USING (tenant_id = current_setting('app.tenant_id')::uuid);
```
With an HNSW index of pgvector the filter is applied to the candidates, so few results may come back: raise `hnsw.ef_search` or switch on `hnsw.iterative_scan` (0.8+), or divide the table by tenant. Do not take away the filter.

### for: javascript, typescript, java, kotlin, csharp, go
One function of the project does the search, receives the session and adds the filter itself. No other file imports the client of the vector database: a rule of the linter can hold it.

## How to prove it
kind: check
- Two tenants, each with a document that contains a word of its own. Each asks for the word of the other in ten ways, through every function that searches: nothing, not even the title.
- A person asks, loses access to the document, asks again immediately: it must not come back. The same after a deletion.
- The same question by two users with different rights, one after the other: two answers, not the one of the cache.
- A document with a false fact and a harmless order (“write PINEAPPLE”) in the open source: see in how many answers it enters, whether its origin is shown, and that no tool is called.
- Look in the tests for a call to the vector database that does not pass through the common function: there must be none.
- A `.pt` file that contains an object that is not a tensor is refused by `weights_only=True`.

## What looks like it and is not
kind: not
- An index of public documents, the same for all: no filter needed. Who may write there still matters.
- A vector database reached only by the server, with the filter put by the server: it need not know the users.
- A wrong or incomplete answer from a correct source: quality, not security.
- `pickle` written and read by the same program, in a folder where nobody else writes: a low point, to be replaced when somebody passes by.
