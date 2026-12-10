# Design decisions

## What I built

I built a llm gateway that forwards non streaming text chat requests to Groq's GPT-OSS 20B model in this each caller have a gateway issued key with its own request allowance. pstgresql stores the keys quota and the token usage and estimated cost for each completed call, callers can check their remaining requests and lifetime spend through GET /usage or at demo page.

## Request lifecycle

Client
  |
  v
Gateway (validate API key of gateway, key is stored in db encoded in sha256)
  |
  v
Check usage limits (PostgreSQL)
  |
  +---- Limit exceeded ----> Return 429 error
  |
  v
Send request to Groq
  |
  v
Generate response
  |
  v
Save token usage in db for that specific key
  |
  v
Return response to client

If Groq fails or times out:
  |
  v
Record failed request
  |
  v
Return HTTP error

The gateway hashes the caller key to look up its database record after that psses it checks the estimated input size for the input string and then sends it to Groq while also checking if the request is within the quota limit for the key. When Groq replies the gateway records the key ID, model, timestamp, input and output tokens, and estimated cost (estimate cost is calucalted by present of price of per million tokens in env) . `GET /usage` reads the live request balance and total completed calls for the authenticated key.

## Five decisions

### 1. Cap requests and price actual tokens
I chose request counts because the gateway knows before generation that each accepted call needs one slot. earlier i used token budget version a short prompt was estimated at 280 input tokens when Groq reported 79. I tightened the estimate but eventually switched to the request count as the token was creating a problem for demo as it needs to be fast so setting token limit low was exausting the budget too fast even not completing 1 call properly and keeping it laarge may not work for demo.

there are 2 types of call i set a short and long call which can each use one slot, while producing different estimated costs as cost is still being calculated based on actual tokens to keep to as close as possible to real spend.

### 2. Return one response after saving usage

I chose non streaming and synchronous approach in the request lifecycle. This lets me read groq's complete usage record and write it with the quota update before sending a success response. A caller can check `/usage` immediately afterward. 

The tradeoffs is waiting for the full reply and the database write. the straming one can be great for token cap as the provider can send chunks so we can deduct token as they arrive and there can faileure of getting total token usage from provider if any error accour, so to consider streaming is an option we must use the local model or a personal hosted model as there we have more control.

### 3. Make one provider attempt with a deadline

I considered retrying, switching to a second provider, and returning a clear error after one attempt. I chose one Groq call with a 15-second timeout. Groq throttling maps to `503`, a provider failure to `502`, and a timeout to `504`. 
The gateway releases the reservation after a clear pre-generation rejection.

However the cost is that failures reach the caller and a Groq outage interrupts service, i consider adding another provider but its not worth as chat context can't be copied from one provider to another without adding shared memory server or summarizing the conversation or exporting/importing memory so it will not be very useful for the demo although it all can be done with adding more services.


## Why the gateway enforces budgets

There can be multiple reasons for gateway to enforces budget for example to prevent abuse of service and to control the cost of the service. if we dont have a budget system then a user can make a request and if it fails then he can make another request and so on and in this way he can make a lot of requests and we cant stop it ,also the cloud provider can charge for each request as it hts the cloud making it expensive to maintain.


## When two requests compete for the last slot

when two call arrives as same time or in very small time interval , for example there is only 1 call left in this case the one which reserves the last slot gets the access to that call, if there is no reserved call left then there wont be any call and it will return 429 error.


## Scope cuts

I left streaming, tool calling, multiple providers, and caching outside the demo. They would add request shapes and failure cases while the core demo needs an allowed call, a blocked call, and a verifiable usage record.

## Decision I am least confident about

I am least confident about whether a request cap was the right choice for this demo, groq errors and token prices estimate as implimenting them made the limit easy to demonstrate.

The downside is that two successful calls can have very different costs and still use one slot each. The gateway uses groq's reported input and output tokens and my configured rates to estimate spend. 

If groq times out after generation may have started, the gateway counts the request and marks its cost as unknown. If groq rejects it before generation, the slot is released.

## Where it breaks and what I would do with another week

I would add reservation expiry and a reconciliation job that records unresolved outcomes before adjusting the quota.
I would add metrics for provider latency, timeouts, and quota rejections, then use those signals to decide whether a second provider is worth to be added.
I would add tool support , streaming, caching and few more features to make it more usefull and production ready.
