import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  IMPORT_CONTEXT_KEY,
  assertImportDefaultsWritable,
  extractImportContextWindows,
  mergeCatalogPresetIntoModel,
  normalizeImportDefaults,
  parseImportContextWindow,
  withoutImportDefaults,
} = await jiti.import("../lib/model-import.ts");

test("parseImportContextWindow accepts positive integers and rejects invalid input", () => {
  assert.equal(parseImportContextWindow("128000"), 128000);
  assert.equal(parseImportContextWindow(200000), 200000);
  assert.equal(parseImportContextWindow(""), undefined);
  assert.equal(parseImportContextWindow("abc"), undefined);
  assert.equal(parseImportContextWindow(-100), undefined);
  assert.equal(parseImportContextWindow(12.5), undefined);
});

test("withoutImportDefaults strips desktop-only provider field before saving models.json", () => {
  const draft = {
    providers: {
      custom: { baseUrl: "https://api.example.com", [IMPORT_CONTEXT_KEY]: 128000, models: [] },
      plain: { baseUrl: "https://other.example.com", models: [] },
    },
  };
  assert.deepEqual(extractImportContextWindows(draft), { custom: 128000 });
  const cleaned = withoutImportDefaults(draft);
  assert.equal(IMPORT_CONTEXT_KEY in cleaned.providers.custom, false);
  assert.equal(cleaned.providers.custom.baseUrl, "https://api.example.com");
});

test("mergeCatalogPresetIntoModel fills empty fields and applies default context window", () => {
  const discovered = { id: "claude-sonnet-4-6", reasoning: true };
  const preset = {
    name: "Claude Sonnet 4.6",
    reasoning: false,
    input: ["text", "image"],
    contextWindow: 200000,
    maxTokens: 64000,
    cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  };
  const merged = mergeCatalogPresetIntoModel(discovered, preset, 128000);
  assert.equal(merged.name, "Claude Sonnet 4.6");
  // Preserves provider-discovered reasoning=true instead of overwriting with catalog false.
  assert.equal(merged.reasoning, true);
  assert.deepEqual(merged.input, ["text", "image"]);
  // Explicit provider default context window overrides catalog default on import.
  assert.equal(merged.contextWindow, 128000);
  assert.equal(merged.maxTokens, 64000);
});

test("normalizeImportDefaults converts valid string values to numbers and rejects invalid values", () => {
  const normalized = normalizeImportDefaults({
    providers: {
      custom: { [IMPORT_CONTEXT_KEY]: "128000", models: [] },
    },
  });
  assert.strictEqual(normalized.providers.custom[IMPORT_CONTEXT_KEY], 128000);
  assert.throws(
    () => normalizeImportDefaults({ providers: { bad: { [IMPORT_CONTEXT_KEY]: "nope", models: [] } } }),
    /bad/,
  );
  // When initial defaults failed to load, editing a single provider must not overwrite others.
  assert.doesNotThrow(() => assertImportDefaultsWritable({ providers: { plain: { models: [] } } }, false));
  assert.throws(
    () => assertImportDefaultsWritable({ providers: { a: { [IMPORT_CONTEXT_KEY]: 128000, models: [] } } }, false),
    /reload Settings/i,
  );
});
