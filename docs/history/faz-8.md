# Phase 8 — history

Old handoff notes moved out of STATUS.md.

### 01-file-storage — done (9e4dd63)
- What's there: spec files.ts (parseSize, formatSize, validAccept, acceptsFile, isFileRef, DEFAULT_MAX_FILE_SIZE; FL001/FL002; field max_size in bytes); core files/ (FileStore, diskStore, memoryStore, createFileService: upload/download/remove/purge); server files.ts (fileRoutes); serve --files (fileStoreFor)
- Next step uses: POST /api/v1/<object>/<id>/files/<field>?name= (raw body, content-type) → {data: doc}; GET/DELETE …/files/<field>[/<fileId>]; value {id,name,size,type} or a list when multiple
- Run: npx vitest run --project node packages/server/src/files.test.ts
- Decision: D-103 (raw-body uploads, server-built keys, DV018)
- Open: purchasing item.image now has max_size 2MB; record delete purges files (soft delete has no restore)
