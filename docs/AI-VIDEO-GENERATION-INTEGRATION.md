# AI Video Studio — Phase B contracts

## Scope

Phase B adds versioned, typed contracts and deterministic validation only. It does not add a GPU worker, generation endpoint, queue, storage, analytics integration or automatic publishing. The current AI Video Studio editor and all existing source/edit/publish behaviour remain unchanged.

## Versioned contracts

- `AI_VIDEO_CONTRACT_VERSION` is the version marker for generation requests and jobs.
- Browser drafts keep `File` objects locally; server-bound requests contain opaque uploaded-reference IDs only.
- Model capabilities must come from the provider's live, verified metadata. A model must explicitly declare video output, supported aspect ratios/resolutions, reference-image support and a per-clip duration limit.
- The requested final duration (10–300 seconds) is the assembled video duration. Each scene must independently fit the selected model's verified single-clip limit; the timeline may contain multiple scenes.
- Validation rejects unknown character references, duplicate identifiers, invalid timelines, unsupported output settings and model capability mismatches.

## Existing YouTube publishing handoff

`createAIVideoExportedShortResult` converts only a `completed` job with valid output metadata and an MP4-typed Blob with an MP4 `ftyp` container header into the existing `ExportedShortResult` shape from `src/lib/shortExporter.ts`.

The existing publisher remains responsible for destination-channel verification, explicit confirmation, visibility/scheduling and upload. This conversion is a handoff contract check, not a substitute for worker-side ffprobe/full-decode validation or rights/policy review. Failed, cancelled, incomplete or malformed jobs cannot be handed to the publisher.

## Acceptance tests

Run `npm run test:ai-video`. The suite covers:

- A valid 30-second draft and continuous scene timeline.
- Invalid duration, gaps, overlaps, incomplete timelines and unknown character IDs.
- Live-model capability matching, unsupported aspect ratio/resolution/model, and per-scene duration limits.
- Conversion of a completed MP4 into the existing publisher contract.
- Blocking failed jobs, non-MP4 blobs and invalid output metadata.

## Infrastructure not implemented in this phase

No private GPU worker, verified WanGP adapter, durable job queue, object storage, worker authentication/secrets, real rendering, analytics API or unattended scheduler is configured by these contracts. The UI must continue to show the worker as unavailable until a real worker is configured and verified. Do not treat Google Colab free runtimes as a persistent production worker.

## Preservation and rollback

Changes are limited to AI Video contract/validation code and this document on `feature/ai-video-generation-integration`. No changes are made to `main`, the editor UI, existing exporter, OAuth, channel identity checks or YouTube publisher. Rollback is a revert of the Phase B commit; no database migration or external resource is created.
