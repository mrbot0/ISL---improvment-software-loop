---
title: Payments
about: Taking and giving back money: amount decided by the server, outcome confirmed by the provider, one charge for each intention, no card data.
group: logic
cwe: 602, 345, 841, 837, 472, 311
owasp: A06:2025, A08:2025, API6:2023
checked: 2026-12
---
The provider does the difficult part. What is left to the project is to say how much, to believe only the provider about the
outcome, and not to do anything twice: these are the three places where money is lost.

## What goes wrong
kind: danger
- The amount comes from the page: a purchase of 900 is paid 1.
- The order is delivered when the browser comes back to `/success`: that address can be opened by anybody without paying.
- A time limit passes, the program tries again, the customer is charged twice. Or a notice arrives twice and the credit is given twice.
- Card numbers passing through the server, or left in a log, bring the whole system under the rules of the card industry (PCI DSS 4.0.1).
- Lists of stolen cards are tried on the form with amounts of a few cents: commissions, disputes, and the account closed by the provider.
- Severity: critical when goods or money come out without payment, or a stranger can move funds or ask for refunds; high for double charges; high for card data stored.

## How to recognise it in the code
kind: signs
when: stripe, paymentIntents, PaymentIntent, checkout.sessions, unit_amount, amount_cents, amount_received, client_reference_id, payment_status, paypal, braintree, adyen, mollie, redsys, satispay, refund, refunds.create, payout, chargeback, idempotencyKey, idempotency_key, Idempotency-Key, cvv, cvc, card_number, cardNumber, iban, success_url
- `amount: req.body.amount`, price in a hidden field, currency chosen by the client and used with the number of another one.
- The state “paid” written in the route of the return, or because the page says `status=succeeded`.
- Notice of the provider without a verified signature; amount, currency and order of the notice not compared with those of the order.
- `price * 100` with a decimal number: `19.99 * 100` is 1998.9999999999998. `toFixed` and `parseFloat` on money.
- Always two decimals: yen and won have none, the dinar of Kuwait has three.
- Creation of a charge without an idempotency key, or with a new one at each attempt.
- Refund without looking at the sum of the refunds before, at the state, at who asks.
- Test keys and live keys chosen by a flag of the request; test cards accepted in production.
- Fields `cardNumber`, `cvv`, `pan` that reach the server, a session recorder on the page of the payment.
- Bank details of who receives changed with only the session, and used at once.

## The safe way
kind: safe
when: payment, charge, amount, currency, refund, capture, subscription, invoice, webhook, idempotency, order, payout, card
- The client says which articles. The server computes the total, saves it in the order, and creates the payment with that amount and with the identifier of the order inside.
- Money as a whole number in the smallest unit, together with its currency, in one type. Decimals only to show it. Taxes and shares: round in one place, and the last share takes what is left.
- “Paid” is written in one point, called by the notice of the provider: verified signature, then the payment read again from the provider, then order, amount, currency, and the receiving account compared.
- Methods that take days (bank debits, transfers): the end of the checkout is not the payment. Wait for the state that says paid.
- One key for each intention to pay, made before the call and saved with the order, the same at each new attempt. An error of the network means “I do not know”: ask the provider, do not create another.
- Record the identifier of each notice with a unique index, in the same transaction as the effect. A job compares every day your orders with the movements of the provider.
- States: created, waiting, paid, partly refunded, refunded, disputed, failed. Changes with the old state in the condition; a late notice does not bring back.
- Refund: only up to what was collected less what was given back, to the same instrument, with a role, a reason, and a second person above an amount.
- Card data go from the browser to the provider (its fields or its page). You keep its token, the last four digits, the brand and the expiry. The security code is never kept, not even encrypted.
- The page of the payment has few scripts, each authorised, and a strict content policy: PCI DSS has asked for it since March 2025.
- Limit the attempts by card, account, address and in total; strong authentication (3-D Secure) when the risk is high.
- A new account for the money that goes out: a new proof of who asks, a notice to the old contacts, and some days before the first use.

### for: javascript, typescript
```js
const order = await orders.create({ userId, items, totalCents: priceOf(items), currency: 'eur', payKey: randomUUID() });
await stripe.paymentIntents.create({ amount: order.totalCents, currency: order.currency, metadata: { orderId: order.id } }, { idempotencyKey: order.payKey });
```
In the notice `checkout.session.completed` look at `payment_status === 'paid'`: with delayed methods it is `unpaid`, and `checkout.session.async_payment_succeeded` comes later.

### for: python
`Decimal` from a string, `int((price * 100).quantize(Decimal("1"), ROUND_HALF_UP))` for two decimals. Django: `transaction.atomic()` with `select_for_update()` on the order, and the call to the provider outside of the transaction. `transaction.on_commit` for what must start after.

### for: java, kotlin
`BigDecimal` from a string with `setScale(currency.getDefaultFractionDigits(), RoundingMode.HALF_UP)`; comparison with `compareTo`, not `equals`. Stripe: `RequestOptions.builder().setIdempotencyKey(order.getPayKey())`.

### for: csharp
`decimal`, and `Math.Round(x, 2, MidpointRounding.AwayFromZero)`: by default halves go to the even digit. The event is read with `EventUtility.ConstructEvent(json, header, secret)`.

### for: go
`int64` in the smallest unit, never `float64`. `params.SetIdempotencyKey(order.PayKey)`. `webhook.ConstructEvent(body, header, secret)` on the raw bytes.

### for: php
Whole numbers, or `brick/money`, `moneyphp/money`. `(int) (19.99 * 100)` gives 1998. `\Stripe\Webhook::constructEvent($raw, $header, $secret)`.

### for: ruby
`amount_cents` with `money-rails`. `(19.99 * 100).to_i` gives 1998: `BigDecimal("19.99") * 100`. `Stripe::Webhook.construct_event(request.raw_post, header, secret)`.

## How to prove it
kind: check
when: test, payment, refund, webhook, stripe
- In the test mode of the provider, or with a double of it: send `amount`, `price`, `currency` in the body; the charge has the amount of the server.
- Open the address of success without paying: the order is still waiting.
- Notices: false signature; right one with an amount lower than the order; with another currency; for the order of another; twice; in the opposite order. Only the good one changes something, and once.
- Make the answer to the creation get lost (time limit after the provider has worked) and try again: one charge only.
- Refunds of 60 and 60 out of 100, also together: one passes.
- Currencies with 0, 2 and 3 decimals; three equal shares of 100.00 that add up to 100.00.
- Search log, database and recordings of the test for the number of the test card: absent.

## What looks like it and is not
kind: not
- The publishable key of the provider in the page.
- The return page that shows “thank you” by reading the state from the server.
- Test card numbers in the tests, published by the provider for that.
- A total shown by the page, computed there for convenience, if the server computes it again.
