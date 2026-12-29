---
title: Elasticsearch and OpenSearch
about: Mappings that cannot change, analysed text and exact values, pages, bulk loads that fail in part, keeping the copy equal.
uses: elasticsearch, @elastic/elasticsearch, elasticsearch-py, elasticsearch-dsl, elastic-transport, co.elastic.clients, Elastic.Clients.Elasticsearch, NEST, github.com/elastic/go-elasticsearch, opensearch, opensearchpy, opensearch-py, @opensearch-project/opensearch, org.opensearch.client, OpenSearch.Client, elasticsearch-rails, searchkick, elasticsearch/elasticsearch, spring-boot-starter-data-elasticsearch, logstash, kibana
checked: 2026-12
versions: Elasticsearch 9.6 is the newest, 8.19 has support until July 2027. OpenSearch 3.10 and 2.19: born from Elasticsearch 7.10, with its own clients and its own names for the newer functions.
---
It is a search engine that is some seconds late, not a database: no transactions, no relations, and answers that can be partial
without an error. The data have their home elsewhere, and it must always be possible to build the index again from there.

## Mappings
kind: types
when: mappings, properties, keyword, text, dynamic, createIndex, indices.create, nested, putMapping, date, scaled_float, ignore_above, flattened, _reindex, aliases
- The type of a field that exists cannot be changed: a new index, `_reindex`, and the alias moved in one call. The program always uses the alias (`products`), never the name of the index (`products-v3`). Only additions are possible in place.
- Write the mapping by hand with `"dynamic": "strict"`, or `false`. With the automatic one the first document decides: `"2026-12-29"` becomes a date and the next one, `"n/a"`, is refused; every new key of a free object becomes a field, up to the limit of 1000. For free keys `flattened` (OpenSearch: `flat_object`).
- `text` is divided into words and is for searching; `keyword` is the exact value, for filters, order, grouping. Usually both: `"type": "text", "fields": { "raw": { "type": "keyword" } }`.
- Ids and codes are `keyword`, even if made of digits: faster for equality. Money `scaled_float` with `scaling_factor: 100`, or cents in `long`.
- A list of objects is flattened: “size M and colour red” matches a product with M blue and L red. `nested`, with `nested` queries, if the pairs matter; each element is one more document inside.
- `null` and `[]` are not indexed: they are found with `must_not: { exists: ... }`.
- Do not switch off `_source`: without it there is no update and no `_reindex`.

## Queries
kind: data
when: search(, query, match, term, bool, filter, must, should, multi_match, wildcard, query_string, fuzziness, analyzer, highlight, minimum_should_match
- `term` on a `text` field finds nothing: the text was made lower case and divided, the value was not. `term` on `.raw`, `match` on the text.
- Yes or no conditions go in `filter`: no score, and kept in the cache. In `must` only what must weigh in the order.
- `should` beside a `must` or a `filter` is optional: it only raises the score. To make it necessary `minimum_should_match: 1`.
- `match` puts OR between the words: `"operator": "and"` or `minimum_should_match: "75%"`.
- `query_string` with the text of a user gives errors on `/` or `(` and gives access to any field: `simple_query_string` with `fields`, or `multi_match`.
- `wildcard` that starts with `*` reads all the terms: for parts of words `edge_ngram`, `search_as_you_type`, or the `wildcard` type of field.
- `edge_ngram` only when indexing, with a different `search_analyzer`, otherwise everything matches everything.
- When the result is strange: `_analyze` with the field shows the words, `"explain": true` the score, `_validate/query?explain` the query.
- Set the analyzer of the right language; accents with `asciifolding`. Synonyms at search time, so that they can change without indexing again.

## Pages, counts, groups
kind: performance
when: from, size, search_after, scroll, aggs, track_total_hits, point in time, openPointInTime, cardinality, composite, date_histogram, max_result_window
- `from` + `size` stops at 10,000 results. Do not raise the limit: `search_after` with a point in time and an order that ends with a unique field. `scroll` is the old way.
- `hits.total` stops at 10,000, with `"relation": "gte"`: `track_total_hits: true` only if the exact number is needed.
- `size` is 10 if it is not written: “results are missing” is often this.
- `terms` gives the first 10 groups, and with several shards the numbers are approximate: look at `doc_count_error_upper_bound`. For all of them, `composite` page by page. `cardinality` is an estimate.
- `date_histogram` counts in UTC: give `time_zone`, and `calendar_interval` for days and months.
- `size: 0` when only groups are needed; `_source: ["id", "name"]` or `fields` instead of the whole document.
- Always look at `timed_out` and `_shards.failed`: the answer is 200 with a part of the data. In ES|QL look at `is_partial` (partial answers are the default since 8.19 and 9.1), and write `LIMIT`: without it one gets 1000 rows.

## Writing
kind: errors
when: bulk, helpers.bulk, index(, update(, delete_by_query, refresh, 429, es_rejected_execution_exception, version_conflict, if_seq_no, retry_on_conflict, wait_for
- `_bulk` answers 200 even if half of the operations failed: `errors: true`, and one status for each element. Repeat only those with 429, with growing pauses; record the others (400 is a value that does not suit the mapping).
- Blocks of 5 to 15 MB, not “ten thousand documents”. Few requests in parallel: at a 429 slow down.
- Give the `_id` of the source: repeating then changes nothing. With automatic ids each repetition makes a duplicate.
- A document is found after a refresh, normally within a second. `refresh=wait_for` where a person must see the change at once; never `refresh=true` for each document. `GET` by id sees it immediately.
- Two updates that cross each other: `if_seq_no` and `if_primary_term`, or `version_type=external` with the version of the source, so that an old event does not cover a new one.
- An update writes the whole document again: counters that change at each visit do not belong here.
- Large load: `refresh_interval: -1` and `number_of_replicas: 0`, then put them back.

## Keeping it equal to the database
kind: concurrency
when: sync, reindex, outbox, indexer, afterSave, listener, CDC, debezium, logstash, searchable, callback
- Writing to the database and then to the index in the same request leaves the two different at the first error. Write the event in a table within the same transaction (outbox), or read the log of the database, and index from there with repetitions.
- Index the document as read from the database at that moment, not the piece contained in the event: the order of the events then matters less.
- Deletions are what gets forgotten: also those by cascade, and those of rights that were withdrawn.
- There must be a command that builds the whole index again in a new one and then moves the alias, and a regular comparison of the numbers.
- After the search read rights and prices from the database if they matter: the index is behind.

## Shards, memory, age
kind: resources
when: number_of_shards, number_of_replicas, ILM, rollover, data stream, heap, shard, circuit_breaking_exception, fielddata, cluster health
- Shards of 10 to 50 GB. One is enough for most indexes; hundreds of small ones (one index per customer or per day) weigh on the cluster. The number of primaries cannot be changed in place.
- Logs and events: a data stream with rollover and deletion by age (ILM; in OpenSearch ISM), not `delete_by_query`, which marks and does not free at once.
- `yellow`: a replica has no place, normal with one node. `red`: data are missing.
- Half of the memory of the machine for the heap, and below 32 GB. Never `fielddata: true` on `text`.
- At 95% of the disk the indexes become read-only: alarm well before.
- Vectors: `k` and `num_candidates`, and the filter inside `knn`, not after it, or few results remain. From 9.2 vectors are not given back in `_source`.

## Clients and security
kind: security
when: new Client(, Elasticsearch(, RestClient, apiKey, basic_auth, verify_certs, 9200, script, request_timeout, highlight, OpenSearch(
- The server is never open to the internet, and the browser does not speak to it: an endpoint of one's own builds the query from few checked fields. A whole query from the client can read other indexes and stop the cluster.
- The filter on the owner is added by the server at every search, also for suggestions and groups: `filter: [{ term: { tenant_id: id } }]`. Test it with two customers.
- An API key for each program, with only its indexes and only the rights it uses. Do not switch off `xpack.security` nor the check of the certificate: give the CA.
- Values in scripts by `params`, never joined into the text: it is unsafe, and compiled each time.
- `highlight` puts tags around text that is not escaped: `"encoder": "html"`.
- Clients: that of Elasticsearch refuses OpenSearch, and the major version of the client must not be above that of the server.
- Set the time limit of requests. The Python client had 10 seconds, and from 9.6 none: `Elasticsearch(..., request_timeout=10)`.
- Upgrades go through the last minor (8.19 before 9). An index made two major versions before must be built again first.
