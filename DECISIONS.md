# Design decisions

## What I built

I built a LLM gateway that forwards non streaming text chats to groq's GPT-OSS model. each caller uses a gateway key with its own request allowance, postgresql stores quota state, token usage, and estimated spend also the same service exposes an authenticated usage endpoint, openAPI docs, and a small browser demo.

[Live demo](https://llm-gateway-15gb.onrender.com/) · [Swagger UI](https://llm-gateway-15gb.onrender.com/docs/) · [CLI walkthrough](README.md#try-it-with-curl)

## Architecture and request flow

```mermaid
flowchart TD
    Client["Caller · curl, Swagger, or demo page"] --> Auth["Express · authenticate gateway key and validate input"]
    Auth --> Reserve["PostgreSQL transaction 1 · lock key row and reserve one request"]
    Reserve -->|Quota exhausted| Denied["Return HTTP 429"]
    Reserve -->|Reservation committed and lock released| groq["Call groq using the server-side provider key"]
    groq -->|Reply and reported usage| Settle["PostgreSQL transaction 2 · record usage and settle quota"]
    groq -->|Error or timeout| Failure["PostgreSQL transaction 2 · record failure and settle quota"]
    Settle --> Success["Return reply, token counts, and estimated cost"]
    Failure --> Error["Return a clear HTTP error"]
```

1. Authenticate and validate - express hashes the callers API key using SHA-256, verifies it against db, and validates the request. The groq API key stays in the env
2. Check and reserve quota - a short db transaction checks the available quota and reserves a request slot if the limit is reached it returns 429 without calling groq
3. Generate response - the gateway forwards the validated request to groq with the configured model and a 512-token output limit no db locks are held during this call
4. Track & Respond - the gateway records token usage, estimated cost, and request status settles the reservation, and returns the response, users can check their quota and usage through GET /usage.

## Four design decisions

### 1. Cap requests and estimate spend from tokens

In early token cap implementation i did a short prompt was estimated at 280 input tokens while groq reported 79. I tightened that estimate and switched the quota unit to requests so the cutoff is repeatable in the demo. Two accepted calls can consume one slot each while having different token costs.

I estimate spend by multiplying groq's reported input and output counts by their respective configured rates in env . i store the result as integer nanodollars and display it in USD. The tradeoff is that i can bound how many calls a key makes while the total estimated spend still varies.

### 2. Return one response after saving usage

I chose a non streaming reply and synchronous settlement so the usage record and quota update commit together before the client receives a successful response, the caller can then check `/usage` immediately.
The tradeoff is waiting for the full reply and the database write, streaming would also need a policy for incomplete replies and missing final usage when a connection drops.

### 3. Make one provider attempt with a deadline

I chose one groq attempt with a 15 sec timeout a clear pre generation rejection releases the reservation, including groq throttling which the gateway maps to `503`, other upstream failures return `502`, and a timeout returns `504`. 
When it is unclear whether generation started, I count one request and record the token usage and cost as unknown.

This avoid repeating generation when groq may have already started the first attempt. 
The tradeoff is that callers see transient failures and an outage can interrupt service. A second provider would require its own adapter, pricing, and rules for when to switch and to make it robout there should a seprate memory service so that context between providers can be mentained.

### 4. Support a narrow Chat Completions schema

I kept `POST /v1/chat/completions` and familiar fields such as `messages`, `choices`, `finish_reason`, and `usage`. The gateway sets the model and output cap, and its response adds a cost estimate. The tradeoff is that callers need to use the supported non streaming text subset.

## Why enforce budgets at the gateway

There can be multiple reasons for gateway to enforces budget for example to prevent abuse of service and to control the cost of the service. if we dont have a budget system then a user can make a request and if it fails then he can make another request and so on and in this way he can make a lot of requests and we cant stop it ,also the cloud provider can charge for each request as it hts the cloud making it expensive to maintain.


## When two requests compete for the last slot

when two call arrives as same time or in very small time interval , for example there is only 1 call left in this case the one which reserves the last slot gets the access to that call, if there is no reserved call left then there wont be any call and it will return 429 error.

## Deliberate scope cuts

I left streaming, tool calling, multiple providers, and caching outside the demo. They would add request shapes and failure cases while the core demo needs an allowed call, a blocked call, and a verifiable usage record.

I chose self service key creation for the public demo so reviewers can generate fresh keys and reproduce the limit themselves. The quota applies to each key. Visitors can make additional keys, so the demo has no account wide spend ceiling. A production rollout would need controlled key issuance and a shared limit.

## Decision I am least confident about

I am least confident about whether a request cap was the right choice for this demo, groq errors ,demo based on one model approach and otuput cap i put and token prices estimate as implimenting them made the limit easy to demonstrate .

The downside is that two successful calls can have very different costs and still use one slot each. The gateway uses groq's reported input and output tokens and my configured rates to estimate spend.

If groq times out after generation may have started, the gateway counts the request and marks its cost as unknown. If groq rejects it before generation, the slot is released.

## Where it breaks and what I would do with another week

- A crash after reservation can leave a slot pending. I would add reconciliation for stale reservations and record ambiguous provider outcomes so a slot can be reviewed before it is released.
- Replaying a request after a lost response can generate twice. I would add per-key idempotency so a caller can safely retry the same operation.
- A groq outage affects every key. I would measure provider latency, timeouts, and throttling before adding a second provider.
- Published prices and prompt overhead can change. I would version the rates and add a small live check against groq usage fields.
- I will add cashing and multiple provider as chance of things breaking for 2 days time is high if that added
