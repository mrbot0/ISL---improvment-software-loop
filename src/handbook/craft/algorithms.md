---
title: Algorithms and data structures
about: How cost grows with the data, which structure fits which question, the classic mistakes, and how to show that an algorithm is right.
checked: 2026-12
---
Few programs need a clever algorithm; many contain a slow one by accident, hidden behind a call that looks like a single step.
The second source of faults is the border: empty, equal elements, the last index, the comparison that contradicts itself.

## How the cost grows
kind: performance
when: for, while, nested, includes, indexOf, contains, reduce, concat, complexity, O(n, quadratic, slice, unshift
- With about 100 million simple steps a second: n squared is fine up to some 10,000 elements, n cubed up to 400, n log n up to a few million, 2 to the n up to 25, all the orders of n things up to 11.
- Ask for the n of three years from now, not of the test data.
- Loops nobody sees: `x in list`, `includes`, `indexOf`, `contains` on a list; insertion or removal at the front of an array; `substring` and slices that copy; joining strings with `+=` where strings cannot change; a lazy relation of an ORM.
- `reduce((acc, x) => ({ ...acc, [x.id]: x }), {})` copies the whole object at each step: with 10,000 elements it is 50 million copies. Fill one object in a loop.
- Sorting inside a loop to find the smallest each time: use a heap, or sort once.
- Test of doubling: measure with n, 2n, 4n. Times that double are linear, times that become four times are quadratic, whatever the code looks like.
- Memory grows too: a table of n by n numbers of 8 bytes is 800 MB for n = 10,000.

## Which structure for which question
kind: idiom
when: Map, Set, dict, HashMap, heap, PriorityQueue, deque, queue, tree, sorted, trie, graph, top, unique, lookup
- “Is it there?”, “give me the one with this key”: hash set, hash map. Build it once before the loop.
- “In order”, “between a and b”, “the next after x”: sorted array with binary search if it changes little, balanced tree if it changes often.
- “The k largest of n”: a heap of k elements, n log k, and only k in memory. Sorting everything is fine when n is small.
- First in, first out: a double-ended queue. Taking from the front of an array moves all the others.
- “Begins with”: a sorted array and a range, or a trie. “Contains”: an index of trigrams, not a scan of each request.
- “Which ones are connected?”: union-find. “Which intervals overlap?”: sort by start, then one pass.
- “Have I seen it, more or less?”: a Bloom filter, 10 bits for each element for 1 per cent of false yes, never a false no. “How many different, more or less?”: HyperLogLog, 12 KB for an error under 1 per cent.
- Arrays that sit together in memory beat linked lists almost everywhere, also for insertions in the middle of a few hundred elements.
- Several things in need of the same data by different keys: two maps to the same objects, updated in one single place.

## Borders, order and equality
kind: pitfalls
when: sort, sorted, compare, comparator, compareTo, binary search, bisect, mid, length, equals, hashCode, modulo
- Use half-open ranges, from the first included to the last excluded: the length is the difference, two neighbours share no element, and empty is not special.
- Binary search: the middle is `lo + (hi - lo) / 2`, because the sum can go over the integer; each turn must make the range smaller; decide whether you want the first of the equal ones. Use the one of the library.
- A comparison must be consistent: if a is before b, b is not before a. Returning true or false in place of negative, zero, positive, comparing with a random number, or subtracting two integers that overflow gives a wrong order or an exception, and only with certain data.
- NaN is neither smaller nor larger nor equal: take it out before sorting.
- `[10, 9, 1].sort()` in JavaScript gives 1, 10, 9: without a comparison it sorts as text.
- For equal elements add a second key that is unique. Without it pages, reports and tests change from one run to the next.
- The remainder of a negative number is negative in C, Java, JavaScript, Go and Rust, positive in Python and Ruby: for an index use `((i % n) + n) % n`.
- An object used as a key must not change while it is in the map, and equal objects need the same hash.

## Trees, graphs and recursion
kind: idiom
when: recursive, recursion, graph, visited, dfs, bfs, dijkstra, topological, parent, children, cycle, memo, depth, ancestors
- Mark a node as visited when it goes into the queue and not when it comes out: otherwise it goes in many times, and the queue explodes.
- Data that should be a tree has a cycle one day, a folder that is its own grandparent. Keep the set of the ancestors, stop, and say which nodes.
- Recursion on data of others needs a limit of depth. Python stops at 1000 calls, a Java thread after some ten thousand; JSON or folders nested on purpose reach that. Use a stack of your own when depth is not bounded.
- Shortest way: breadth first when each step costs the same; Dijkstra when costs differ and none is negative; Bellman-Ford with negative ones.
- What depends on what: topological order. What is left over at the end is the cycle: print it, it is the message the user needs.
- A recursion that meets the same question again: keep the answers, with a key that has all the arguments that matter. Then bound that store.
- Before writing a graph search over rows of a database, look at a recursive query (`WITH RECURSIVE`): one trip and not one for each level.

## More data than memory
kind: performance
when: stream, chunk, batch, generator, iterator, large file, csv, millions, import, export, spill, partition
- Work by pieces of constant size: read, change, write. Memory must not depend on the size of the input.
- To sort more than fits: sort pieces, write them, then merge them all with a heap. `sort` of Unix does this already, and so does the database.
- To join two large sources: put the smaller in a map and stream the larger; if neither fits, divide both by the hash of the key and join piece by piece; if both are sorted, go through them side by side.
- Go through a table by key (`WHERE id > last ORDER BY id LIMIT 1000`), not with an offset: the offset reads again all it skips.
- A sample of k elements from a stream of unknown length: keep the first k, then let the i-th replace a random one of them with probability k/i.
- Write progress somewhere and make each piece repeatable: a job of six hours will be interrupted.

## Randomness
kind: pitfalls
when: random, Math.random, shuffle, sample, uuid, seed, hash, bucket, modulo, weighted, nanoid
- Shuffle with Fisher-Yates: from the last to the second, swap with a random one among those not yet fixed, itself included. Sorting by a random comparison is not uniform and breaks some sorts.
- `random % n` favours the small numbers when n does not divide the range: use the function of the library for a range.
- Anything somebody could gain from guessing (tokens, codes, prizes) needs the generator of the system for cryptography and not the ordinary one.
- To divide users among n machines with `hash % n`, one machine more moves almost everybody. Consistent or rendezvous hashing moves about 1 in n.
- With 32 bits of hash, two equal ones are likely after 77,000 elements; with 64 bits after 5 thousand million. A hash is not an identity unless it is long.
- Fix the seed in tests and simulations and print it. In production never use a fixed seed or the time.

## Showing that it is right
kind: testing
when: test, invariant, assert, oracle, property, brute force, random, termination, correct
- Write the slow and obvious version in the test, and compare the two on a thousand random inputs of zero to seven elements with few different values. Small and repetitive inputs find nearly every fault of border and of equality.
- Say what is true at each turn of the loop (“everything before i is already sorted”) and what gets smaller each time. If you cannot say it, the loop is not yet understood.
- Check properties that need no known answer: the result has the same elements as the input, the total is unchanged, running it on its own result changes nothing.
- Extremes: empty, one, all equal, already sorted, reversed, the largest number of the type.
- For the speed test, use the worst case and not random data: sorted input, all the same key, the pattern that nearly matches.

## When it is not worth it
kind: pitfalls
- Under some fifty elements a plain scan is as quick as a map, and easier to read.
- Use the sort, the search and the containers of the library. One of your own needs a reason that was measured.
- A better order of growth with a worse constant can lose at the real size: measure at that size.
- Worth reporting always: a cost that somebody outside can choose, such as a regular expression with a repetition inside a repetition, like `(a+)+$`, on text from a request, or a loop up to a number sent by the client.
