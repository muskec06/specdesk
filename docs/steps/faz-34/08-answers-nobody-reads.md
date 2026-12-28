# Phase 34 / 08 — Answers nobody reads

**Goal:** Whoever asks for much and reads nothing cannot fill the memory of the server (found in the review of 33/07).

**Tasks**

- A limit for answers under way for each person and organisation, and an end for a connection that takes nothing for a while; long exports stay possible.
- A time limit for queries of the API, with an answer that says so; reports and exports have a longer one.
- A case in `scripts/breaks.mjs` for each.

**Done when:** 150 connections that ask for the largest answers and read nothing leave the memory within 200 MB of before.

**Out of scope:** limits for whole networks, which are the work of the proxy.
