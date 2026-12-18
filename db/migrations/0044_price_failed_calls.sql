-- A failed call with no token counts was recorded with no cost. Such a failure came back before any output or usage: the
-- provider turned it away, it never connected, or it failed on its server. It is recorded at $0, as recordCall now records
-- those attempts (src/llm/meter.ts). Only rows matching all four conditions change; any other row with no cost is left for
-- scripts/report-cost.ts to name.
update model_call
set cost_usd = 0
where cost_usd is null
  and error is not null
  and input_tokens is null
  and output_tokens is null;
