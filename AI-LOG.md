# AI usage log

## Tools and models

I used codex in this project for design discussion, agrguing with my design aand thinking, code generation and review. it helped build the backend and frontend for a demo app.

## A mistake I caught

I initially tried a token based cap per key, adding 256 tokens per request and 16 per message but the estimates didnt match groq actual usage then i tried a 10% buffer, but setting a reliable cap was still tricky without risking Groq free tier limits. Since token usage can vary drastically so i switched to a simpler request based cap per key but keep the cost per request calculation based on token per req.

## A suggestion I overrode

I changed the plan to a request count cap because reply length and chat history made the small demo key exceed its limit instently, i ran multiple tests it works properly like token based cap works but for the demo purpose i added request based cap because it is easy to demonstrate but i kept token based pricing to show how much each completed call would cost, i also gave suggestion of using groq will be better as the ai provider as it have very good free tier, also only for demo and dev purposes i added a endpoint to reset the budget, and creating new api key of the gateway.

## How I stayed in control

to be in control , first in detail i understand the assignmnet then i agrued ai about the things like how can i ensure the keys limit , the design of backend , calculating price, i didnt let ai to take full control over and just kept allowing the output , i argued each and every decision and i gave my suggestions to the ai which turend out to be better then the ideas of ai, then made a plan together to build it. 

## What I learned from scratch

i learned about how llm works , token system , what are the challenges faced when esuring a limit to a specific key, its not only input and output tokens , but there is also buffer which is present in the input tokens for llm , there are diffrent techniques to estimate tokens for llm and some are accurate some are not.