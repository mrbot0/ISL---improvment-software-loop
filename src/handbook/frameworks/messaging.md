---
title: Messages with Kafka, RabbitMQ and SQS
about: Delivery more than once, order, idempotence, sending together with the database, messages that never pass, limits of each.
uses: kafkajs, @confluentinc/kafka-javascript, node-rdkafka, confluent-kafka, confluent_kafka, kafka-python, aiokafka, faust, org.apache.kafka, kafka-clients, kafka-streams, spring-kafka, Confluent.Kafka, github.com/segmentio/kafka-go, github.com/twmb/franz-go, github.com/IBM/sarama, rdkafka, amqplib, amqp-connection-manager, rabbitmq, pika, aio-pika, kombu, github.com/rabbitmq/amqp091-go, RabbitMQ.Client, spring-boot-starter-amqp, spring-rabbit, MassTransit, bunny, php-amqplib, lapin, @aws-sdk/client-sqs, sqs, software.amazon.awssdk.sqs, AWSSDK.SQS, sqs-consumer, @aws-sdk/client-sns
checked: 2026-12
versions: Kafka 4.4 (from 4.0 without ZooKeeper), RabbitMQ 4.4 (4.3 until January 2027). kafkajs has had no release since 2023: for new work @confluentinc/kafka-javascript.
---
All of them deliver at least once: the same message arrives again after a crash, a slow handler or a release. The work of the
program is to make the second time harmless, and to decide what happens to a message that never passes.

## At least once: idempotence
kind: concurrency
when: consume, consumer, handler, ack, commitOffsets, eachMessage, @KafkaListener, @RabbitListener, receiveMessage, exactly once, dedup, idempotency
- Confirm after the work, never before: `ack`, commit of the offset or `DeleteMessage` once the data are written. Confirming first loses the message at a crash.
- Between the work and the confirmation the program can stop: the message comes back. So the work must bear being repeated.
- The safest way: in one transaction of the database write the id of the message in a table with a unique key, and the effect. If the id is already there, confirm and go on.
- A check “have I already done it?” followed by the work is not enough: two consumers pass together. The unique key is needed.
- Prefer effects that can be repeated: “state = paid” and not “add 10”. With a version or a time of the source in the message, discard what is older than the state one has: messages sent back from the dead letters arrive after newer ones.
- To services outside (payments, mail) pass a key of idempotence made from the id of the message, not a new one at each attempt.
- The id is given by whoever produces and stays the same when it is sent again. The id made by the broker changes.
- “Exactly once” of Kafka holds from Kafka to Kafka, with transactions and `isolation.level=read_committed`. It does not cover a database or a mail.

## Sending together with the database
kind: data
when: publish, produce, send(, sendToQueue, basic_publish, SendMessage, outbox, transaction, afterCommit, producer
- Writing the row and then sending: if the program stops in the middle the message is missing. Sending first: the message speaks of a row that does not exist. No order of the two is right.
- Outbox: in the same transaction write the row and the message in a table `outbox`; a separate process reads it in order, sends, and marks it. It can send twice: the consumer bears it. Debezium does the same from the log of the database.
- Sending is asynchronous in almost every library: wait for the answer and deal with the error. `producer.send()` without `await`, or `produce()` without `flush()` before the end, loses messages without a word.
- At the closing of the program: stop taking, finish what is under way, `flush`, then disconnect.

## Errors, repetitions, dead letters
kind: errors
when: retry, nack, reject, DLQ, dead letter, x-dead-letter-exchange, maxReceiveCount, RedrivePolicy, backoff, poison, requeue, DefaultErrorHandler
- Two kinds of error: those that pass (network, 503, deadlock) are repeated with growing pauses and some chance in them; those that never pass (broken JSON, unknown type) go at once to the dead letters.
- Without a limit a poisoned message comes back for ever: at full speed in RabbitMQ with `requeue=true`; in Kafka it stops the partition, and all those behind it wait.
- An empty `catch` followed by the confirmation is a lost message. Register it, and put it in the dead letters with the error, the number of attempts, the topic and the offset.
- The queue of dead letters needs an alarm on “more than zero”, an owner, and a tested command to send them back. Otherwise it is a waste bin.
- If the service one depends on is down, all messages fail: stop taking (pause) instead of sending thousands to the dead letters.

## Order
kind: pitfalls
when: order, partition, key, MessageGroupId, sequence, concurrency, prefetch, x-single-active-consumer
- There is order only inside a partition (Kafka), a group (SQS FIFO), or a queue with one consumer that takes one message at a time (RabbitMQ). Never in the whole.
- Key or group = the id of the object whose order matters (`order-42`). Without a key the events of one object go to different partitions. A single constant key puts everything in one.
- Adding partitions changes where a key goes: old and new events of an object can cross. Decide the number with room to spare.
- Working in parallel inside the consumer, or repeating one message while going on with the others, breaks the order.
- Better not to need it: a version in each message, and what is older than the present state is discarded.

## Form of the message
kind: types
when: schema, avro, protobuf, JSON.parse, JSON.stringify, schema registry, event, headers, payload, version
- Consumer and producer are released at different moments: only add optional fields. No removing, renaming or changing type; for that a new type of event, sent beside the old one for a while.
- Check the message with a schema on arrival: it is input from outside, as a request is. Ignore unknown fields.
- In each one: id, type, version, time in UTC, id for following it (`traceparent` in the headers).
- No passwords or tokens, and as few personal data as possible: a topic keeps them for days or for ever, and they cannot be deleted one by one.

## Kafka
kind: resources
when: kafka, bootstrap.servers, group.id, enable.auto.commit, max.poll.interval.ms, max.poll.records, auto.offset.reset, acks, min.insync.replicas, partitions, retention.ms, linger.ms, eachBatch, group.protocol
- Durability: `acks=all`, `replication.factor` 3 and `min.insync.replicas=2`. With `acks=1` a change of leader loses confirmed messages.
- If the handler takes longer than `max.poll.interval.ms` (5 minutes) the group takes the partition away, another repeats the work, and the commit fails. Fewer messages at a time (`max.poll.records`), or pause and go on calling `poll`.
- The offset that is committed is that of the next one to read: last + 1. With automatic commit do not hand the messages to other threads.
- A new group starts from the end (`auto.offset.reset=latest`) and skips what is there: `earliest` if nothing may be missed. Offsets of a group that has been still for 7 days are deleted.
- More consumers than partitions: the extra ones do nothing.
- Watch the lag of each partition in time, not only in number: with retention of 7 days, a delay of 7 days is loss.
- `cleanup.policy=compact` keeps the last value of each key; to delete one send a null value.
- 4.0+: consumer protocol `group.protocol=consumer`, with shorter pauses at rebalancing. From 4.2 share groups work as a queue, with a confirmation for each record and no order.
- Topics are created with a script, with partitions and retention decided: `auto.create.topics.enable=false`.

## RabbitMQ
kind: resources
when: amqp, channel, assertQueue, queue_declare, prefetch, basic_qos, basic_ack, exchange, routing key, durable, persistent, confirm, x-queue-type, quorum
- To survive a restart three things: `durable` queue, persistent message (`delivery_mode=2`), and publisher confirms. Without confirms the producer does not know that the message was refused.
- A message that no queue takes is thrown away in silence: `mandatory=true` and listen for `return`, or an alternate exchange.
- `prefetch` is without limit by default: one consumer takes the whole queue into memory. Set it from 10 to 100, or 1 for long work.
- Quorum queues (`x-queue-type: quorum`) for what matters: mirrored classic queues are gone from 4.0. They have a limit of 20 deliveries, after which the message goes to the dead letters, or is lost if there is no `x-dead-letter-exchange`.
- From 4.3 `basic.nack` with requeue does not count for that limit, `basic.reject` with requeue does.
- One connection for each process, one channel for each thread; not a new connection for each message. A channel is closed by an error (`PRECONDITION_FAILED`): listen for it and open it again.
- A message left unconfirmed is taken back after 30 minutes (`consumer_timeout`): up to 4.2 the channel is closed too, from 4.3 it holds only for quorum queues.
- Changing the arguments of a queue that exists is an error: new name, or a policy.

## Amazon SQS
kind: resources
when: SQS, ReceiveMessage, VisibilityTimeout, WaitTimeSeconds, DeleteMessage, batchItemFailures, ReportBatchItemFailures, .fifo, MessageDeduplicationId, ChangeMessageVisibility, SNS
- `VisibilityTimeout` is 30 seconds: if the work lasts longer another consumer takes the same message. Set it above the longest work, or renew it with `ChangeMessageVisibility` (12 hours at most). With Lambda, six times the time limit of the function.
- `WaitTimeSeconds: 20`: without it one pays for empty answers, and messages seem to be missing.
- Lambda: one error sends back the whole batch. `ReportBatchItemFailures` in the configuration and `{ batchItemFailures: [{ itemIdentifier: messageId }] }` in the answer; with FIFO stop at the first error and give back all those that follow.
- `SendMessageBatch` and `DeleteMessageBatch` answer 200 with a list `Failed`: read it.
- Redrive policy with `maxReceiveCount` from 3 to 5 (with 1 a simple stop is enough to throw the message away), and the retention of the dead letter queue longer than that of the source: in standard queues the age is counted from the first sending.
- FIFO: duplicates are recognised for 5 minutes only, and one `MessageGroupId` for all means one message at a time.
- A message is 1 MiB at most, and an `ApproximateReceiveCount` above 1 says that it has already been tried.
