# Phase 48 / 03b — Read and told

**Goal:** the way from a register to a screen, and from an approval back to the device, once from end to end.

**Tasks**

- A simulated Modbus TCP device and a small MQTT broker for tests, in the container and in CI.
- Two example connectors: registers to signals and hourly figures by a table of addresses; topics to signals.
- Back again: a command is a record with a workflow (asked, approved by somebody else, sent, confirmed or failed, expired). The connector takes only what is approved and not too old, each once, also after a crash in between, reads back what it wrote and says so in the record.
- Said in the docs in the first lines: interlocks and limits belong in the device or beside it; a server that stands still must leave the plant safe.
- A look whether the connector runs as a plugin of Edgeslot, which has a Modbus reader and an MQTT bridge; only looked at, no code or data taken over.

**Done when:** in CI a value travels from the simulated device to the page, an approved command reaches it once, and one that waited too long never.

**Out of scope:** a real device (the user tries it, with what is theirs), control loops.
