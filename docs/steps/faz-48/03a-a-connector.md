# Phase 48 / 03a — A connector

**Goal:** a small program beside the server brings in what speaks another language, and nothing is lost when one of them stops.

**Tasks**

- A package for programs of their own process: sends signals in lots, records by `upsert`, keeps on disk what could not be sent and sends it later in order, waits longer after each failure, says that it lives.
- It knows the keys and types from the spec of the server and refuses a wrong name at the start, not at the first value.
- Its key has a role of its own; what it may do is one line in the docs.
- `specdesk scaffold connector`; how it is run beside the image (compose, systemd).
- What the server shows about it: when it was heard last, in the integrations screen and as an alert of silence, which signals have.
- The core knows no protocol: Modbus and MQTT live in the examples, their libraries too (license checked, D-007).

**Done when:** the server is stopped for ten minutes while a connector runs, and afterwards no hour is missing and none is there twice.

**Out of scope:** drivers of makers, discovery of devices.
