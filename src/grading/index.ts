import type { GradingProvider } from "./provider";
import { LocalStubGradingProvider } from "./providers/local-stub";

const local = new LocalStubGradingProvider();

export function getGradingProvider(): GradingProvider {
  return local;
}

export * from "./provider";
