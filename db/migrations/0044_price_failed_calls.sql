-- A failed call with no token counts and no output text was recorded with no cost. Such a failure came back before any output
-- or usage: the provider turned it away, it never connected, or it failed on its server. It is recorded at $0, as recordCall
-- now records those attempts (src/llm/meter.ts). Only rows matching all five conditions change. A failed row that kept output
-- text may have been billed for it, so it stays NULL, and scripts/report-cost.ts names it.
update model_call
set cost_usd = 0
where cost_usd is null
  and error is not null
  and input_tokens is null
  and output_tokens is null
  and (raw_output is null or raw_output = '');
