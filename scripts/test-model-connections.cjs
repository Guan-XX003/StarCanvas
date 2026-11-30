const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => module._compile(
  ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  }).outputText, filename);

const { listConfiguredModels, listJixinTemplateModels, jixinTemplateConnections, buildJixinTemplateImport } =
  require("../src/renderer/lib/model-connections.ts");
const registry = () => ({ "manual-video": { category: "video", requestType: "json-video" } });
const legacy = () => ({
  apiConfigs: [
    { id: "manual", name: "Manual", url: "https://manual.example.com", key: "SYNTHETIC_MANUAL" },
    { id: "existing-jixin", name: "Jixin", url: "https://jixing.guancn.uk/", key: "SYNTHETIC_JIXIN" },
    { id: "wrong-jixin", name: "Other", url: "https://jixing.guancn.uk:8443/" },
  ],
  videoModel: "manual-video", videoApiConfigId: "manual",
  videoModelProtocolBindings: { "manual-video": "manual-video" },
  videoModelApiBindings: { "manual-video": "manual" }, modelProtocolRegistry: registry(),
  activeStoredGlobalConfigId: "my-preset", storedGlobalConfigs: [
    { id: "other", config: { apiConfigs: [{ id: "other-key" }] } },
    { id: "my-preset", config: { seedanceDurations: "7\n9" } },
  ],
});

const template = listJixinTemplateModels();
test("an empty catalog stays empty and template preview is neither configuration nor a write", () => {
  assert.deepEqual(listConfiguredModels({}), []);
  assert.deepEqual(jixinTemplateConnections({}), []);
  assert.ok(template.some(row => row.category === "image") && template.some(row => row.category === "video"));
  assert.throws(() => buildJixinTemplateImport({}, [], "", "template"), /TEMPLATE_SELECTION_INVALID/);
});

test("template appends only selected models and preserves manual providers, profiles and defaults", () => {
  const before = legacy(); const pristine = structuredClone(before);
  const choice = template.find(row => row.category === "video");
  const result = buildJixinTemplateImport(before, [choice.id], "", "template");
  assert.deepEqual(before, pristine);
  assert.equal(result.added, 1);
  assert.equal(result.patch.videoModel, `manual-video\n${choice.name}`);
  assert.equal(result.patch.videoModelApiBindings[choice.name], "template");
  assert.equal(result.patch.videoApiConfigId, undefined);
  assert.deepEqual(result.patch.apiConfigs.slice(0, 3), before.apiConfigs);
  assert.equal(result.patch.apiConfigs[3].key, "");
  assert.equal(result.patch.storedGlobalConfigs[1].config.seedanceDurations, "7\n9");
  assert.deepEqual(result.patch.storedGlobalConfigs[0], before.storedGlobalConfigs[0]);
  const repeated = buildJixinTemplateImport({ ...before, ...result.patch }, [choice.id], "template", "repeat");
  assert.deepEqual(repeated, { patch: {}, added: 0, skipped: 1 });
});

test("reuse is restricted to exact approved endpoint; ambiguous providers aren't silently selected", () => {
  const before = legacy(), choice = template.find(row => row.category === "image");
  assert.deepEqual(jixinTemplateConnections(before).map(x => x.id), ["existing-jixin"]);
  assert.throws(() => buildJixinTemplateImport(before, [choice.id], "wrong-jixin", "new"), /TEMPLATE_CONNECTION_CHANGED/);
  const result = buildJixinTemplateImport(before, [choice.id], "existing-jixin", "new");
  assert.equal(result.patch.apiConfigs, undefined);
  assert.equal(result.patch.imageModelApiBindings[choice.name], "existing-jixin");
});

test("existing aliases, channel-level bindings and conflicting protocol names aren't overwritten", () => {
  const choice = template.find(row => row.category === "video");
  const before = legacy();
  before.modelProtocolRegistry[choice.protocol] = { category: "video", custom: true };
  const result = buildJixinTemplateImport(before, [choice.id], "existing-jixin", "new");
  assert.deepEqual(result.patch.modelProtocolRegistry[choice.protocol], before.modelProtocolRegistry[choice.protocol]);
  assert.notEqual(result.patch.videoModelProtocolBindings[choice.name], choice.protocol);
  before.videoModelApiBindings[choice.name.toUpperCase()] = "manual";
  assert.equal(buildJixinTemplateImport(before, [choice.id], "existing-jixin", "new").added, 0);
});

test("overview displays route metadata but never values of keys or request URLs", () => {
  const before = legacy(), result = listConfiguredModels(before);
  assert.equal(result[0].channelName, "Manual");
  assert.equal(result[0].protocol, "manual-video");
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_|https:/);
  before.videoModelApiBindings["manual-video"] = "deleted";
  assert.equal(listConfiguredModels(before)[0].missing, true);
});
