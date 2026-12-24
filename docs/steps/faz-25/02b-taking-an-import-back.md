# Phase 25 / 02b — Taking an import back

**Goal:** A wrong file is undone in one step.

**Tasks**

- An import is one entry in a list of the object, with its file name, counts, person and time.
- It is taken back as a whole while none of its records changed since: new records are deleted, changed ones get their values from before. Otherwise it says which records stand in the way.
- Rights: who may delete and update those records; hooks run as for a form. The audit log says that it was an import, and that it was taken back.

**Done when:** an import with new and changed records is taken back, and one with a record changed since is refused with its name.

**Out of scope:** scheduled imports; files from an outside address.
