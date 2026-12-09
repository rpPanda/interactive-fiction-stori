-- An agent step replays a stored answer to the same request (src/llm/steps.ts replaySteps), looked up by request hash.
create index if not exists model_call_request_sha256 on model_call (request_sha256, stage);
