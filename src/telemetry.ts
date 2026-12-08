import { OpenTelemetry } from "@ai-sdk/otel";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { registerTelemetry } from "ai";

/**
 * Starts OpenTelemetry tracing for a script when an exporter is configured through the standard variables
 * (OTEL_TRACES_EXPORTER, or OTEL_EXPORTER_OTLP_ENDPOINT). Returns a function that flushes and stops it.
 */
export function startTelemetry(serviceName: string): () => Promise<void> {
  if (!process.env.OTEL_TRACES_EXPORTER && !process.env.OTEL_EXPORTER_OTLP_ENDPOINT) return async () => {};
  const sdk = new NodeSDK({ serviceName });
  sdk.start();
  registerTelemetry(new OpenTelemetry({ usage: true }));
  return () => sdk.shutdown();
}
