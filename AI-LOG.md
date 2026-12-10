# AI usage log

## Tools and models

I used codex in this project for design discussion, agrguing with my design aand thinking, code generation and review. it helped build the backend and frontend for a demo app.

## A mistake I caught

My first idea was to use the token cap for limit for the key , in first try i added the 256 tokens per request and 16 tokens per message on top of the local text count but i noticed that the the estimatte didnt match the actual given by groq then i reduced them to average amount of 10% more of the total input tokens as estimate total input token but the limit which i set is not enough and if i move the token limit it can exceed the limit of free groq limit, then i had to change the approach to the Request based cap per key, also genrating and estimating token count is tough as it can change drastically

## A suggestion I overrode

I changed the plan to a request-count cap because reply length and chat history made the small demo key exceed its limit instently but kept token based pricing to show how much each completed call would cost, i also gave suggestion of using groq will be better as the ai provider as it have very good free tier, also only for demo and dev purposes i added a endpoint to reset the budget.

## How I stayed in control

to be in control , first in detail i understand the assignmnet then i agrued ai about the things like how can i ensure the keys limit , the design of backend , calculating price, i didnt let ai to take full control over and just kept allowing the output , i argued each and every decision and i gave my suggestions to the ai which turend out to be better then the ideas of ai, then made a plan together to build it. 

## What I learned from scratch

i learned about how llm works , token system , what are the challenges faced when esuring a limit to a specific key, its not only input and output tokens , but there is also buffer which is present in the input tokens for llm , there are diffrent techniques to estimate tokens for llm and some are accurate some are not.