---
title: Rules of the business that can be bent
about: Requests that are valid one by one and break a rule: prices from the client, negative quantities, steps skipped, limits passed by parts.
group: logic
cwe: 841, 472, 602, 837, 915, 770
owasp: A06:2025, API6:2023, API3:2023
checked: 2026-12
---
No scanner finds these faults: every request is well formed and every query is safe. What is wrong is that a rule known to all in
the company is written only in the page, only in one of the routes, or nowhere.

## What goes wrong
kind: danger
- The client sends the price, the discount, the total or the state, and the server believes it.
- A quantity of -1 lowers the total; a refund is asked twice, or for more than was paid; an amount of 0.004 is rounded to 0 for the payment and to 0.01 for the credit.
- The third step is called without the second: goods without payment, publication without approval, new address without confirmation.
- A limit is checked for each request and not for the sum: ten transfers just below the threshold.
- Free trials, invitations, points and coupons are made in series by accounts created by a program.
- Severity: from who pays the difference. Critical if goods or money come out, or an approval is jumped; high for limits of the contract; low if only the statistics suffer.

## How to recognise it in the code
kind: signs
when: req.body.price, body.price, unitPrice, unit_price, discount, coupon, quantity, body.status, body.role, isAdmin, refund, free trial, credits, referral, checkout, Object.assign(user, setattr(, ...req.body, update_attributes, permit!, $fillable, $guarded, fill(, model_dump, BindingResult, TryUpdateModelAsync, setStatus
- Price, total, rate of exchange, discount, owner, role, state, date read from the body or from a hidden field.
- The whole body given to the model: `{ ...req.body }`, `Object.assign(user, body)`, `permit!`, `$request->all()`, `setattr` in a loop, an entity of the database used as parameter of the route.
- `status = body.status` without a list of what may follow what.
- A number without limits: negative, zero, with decimals where whole pieces are sold, `1e9`, `NaN`.
- The rule only in the form (`max="10"`, a disabled button, a field `readonly`).
- Two roads to the same thing with different checks: site and API, single and bulk, creation and change, old version and new, import from a file, function for the administrators.
- The check done when the order is put in the basket and not when it is confirmed: meanwhile price, stock, coupon and rights changed.
- “First order free” tied to the account, or to an address where `name+1@` counts as another.
- The date of the client used to say whether an offer is still valid.

## The safe way
kind: safe
when: state, transition, rule, price, total, limit, validate, domain, order, approve, refund, coupon, policy
- From the client come choices (which article, how many, which coupon). The server computes everything else from its own data.
- For each route name the fields that may be written. The others are ignored or refused, never passed on.
- States in one table: from which state, to which, who, with what conditions. The change is one statement with the old state in the condition, so that two together do not pass.
- The rule lives in one place (service, domain object, constraint of the database), called by all the roads: site, API, jobs, imports.
- Check again at the moment that counts, in the same transaction as the effect.
- Limits on the sum in a time and on the subject that matters: person, card, company, not on the request. What is above asks for another person, who cannot be the one who asked.
- Numbers: whole and positive, with a maximum decided with who knows the trade. Money in cents, one place that rounds, and the parts that add up to the whole.
- What gives value for nothing (trials, invitations, points): one for each verified fact that is hard to multiply, a value that matures later and can be taken back.
- Keep a record of who did what, with old and new value: abuse is found from there.
- If the rule is not written anywhere, do not invent it: say what is possible today, and ask who decides.

### for: javascript, typescript
```js
const Body = z.strictObject({ items: z.array(z.strictObject({ sku: z.string(), qty: z.int().min(1).max(99) })).min(1).max(50) });
const NEXT = { draft: ['submitted'], submitted: ['approved', 'rejected'], approved: ['shipped'] };
if (!NEXT[order.state]?.includes(to)) throw new Conflict();
```
`z.int()` is of zod 4; in 3 it is `z.number().int()`. A plain `z.object` drops the fields it does not know without a word.

### for: python
Pydantic: `model_config = ConfigDict(extra="forbid")`, `quantity: int = Field(ge=1, le=99, strict=True)`, and different models for reading and for writing. Django: `fields = [...]`, never `"__all__"`; in DRF `read_only_fields` for price, state, owner.

### for: java, kotlin
A record for each request (`record PlaceOrder(@NotNull Sku sku, @Min(1) @Max(99) int quantity)`) with `@Valid`, never the `@Entity`. Constraints on the elements of a list need `List<@Valid Item>`. The method that changes state is on the entity (`order.approve(by)`), and there is no public `setStatus`.

### for: csharp
A type for input, never the class of EF Core. `[Range(1, 99)]`; a missing `int` becomes 0 without an error: `required`, or `int?` with `[Required]`. `[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]` (.NET 8+) refuses unknown fields.

### for: go
A struct for the request, separate from the one of the table. `dec.DisallowUnknownFields()`. A field absent and a zero are the same: use a pointer when the difference matters, and check the limits by hand.

### for: php
Laravel: `$order->update($request->validated())`, with rules `integer|min:1|max:99`; never `$request->all()`; `prohibited` for price and state. `$fillable` without role, price, owner.

### for: ruby
`params.expect(order: [:sku, :quantity])` (Rails 8+) or `require().permit()` with the names. Validations with `numericality: { only_integer: true, in: 1..99 }`. `update_column` and `update_all` jump validations.

## How to prove it
kind: check
when: test, rule, order, state, limit
- Write the rule as a sentence, then the test that tries to break it: “an order that is not paid is not shipped” becomes a call to the shipping of an unpaid one, refused.
- Table of the values for each number: -1, 0, 0.5, 1, the maximum, the maximum plus 1, `1e9`, text, absent.
- Send the body with `price`, `total`, `status`, `role`, `ownerId` added: the row in the database has the values of the server.
- Table of the states: every pair from-to, and only the foreseen ones pass. Generate it from the list, so that a new state is not forgotten.
- Call the steps in another order, twice, and from the old version of the API. Same rule, same answer.
- Ask for two refunds of 60 out of 100: the second is refused. Sum of the refunds never above what was paid.
- Property to check with random sequences of operations: the balance equals the sum of the movements and is never below zero.

## What looks like it and is not
kind: not
- The total sent by the page and compared with the one of the server, with an error if they differ: it is a good protection for who buys.
- An internal function for the staff that can change prices, if it asks for the role and leaves a trace.
- Prices shown different by country or customer: a choice.
- Behaviour that looks strange and is written in the rules of the company: ask before repairing.
