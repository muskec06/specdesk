# Phase 47 / 02c — Narrowed picks

**Goal:** a pick offers only what fits, also when the value it goes by comes from another record.

**Tasks**

- `filter: "project={project}"` where `project` is fetched by a link of the same record: the form knows it once the link is chosen, the server looks again when it saves.
- `check` warns when an object has parts that no view of it shows.

**Done when:** the line of a request is offered only positions of its project, and another one is refused.

**Out of scope:** filters over two links that are not fetched.
