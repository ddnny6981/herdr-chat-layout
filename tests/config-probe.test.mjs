import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROBE = path.join(ROOT, 'mods', 'chat-layout', 'providers', 'config_probe.py');
const runCfg = (env, ...args) => JSON.parse(execFileSync('python3', ['-B', '-X', 'utf8', PROBE, ...args], { env, encoding: 'utf8' }));
const fieldVal = (doc, key) => doc.fields.find((f) => f.key === key)?.value;

test('config_probe reads and atomically updates AGY, Codex, OmO, and Claude configs safely', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-cfg-'));
  try {
    const home = path.join(tmp, 'home');
    const env = { ...process.env, HOME: home, USERPROFILE: home };

    const agyDir = path.join(home, '.gemini', 'antigravity-cli');
    const omoDir = path.join(home, '.omo');
    fs.mkdirSync(agyDir, { recursive: true });
    fs.mkdirSync(path.join(omoDir, 'agent'), { recursive: true });
    fs.writeFileSync(path.join(agyDir, 'settings.json'), JSON.stringify({
      model: 'Orchestrator (Carbon)',
      orchestrator: { planner: 'Gemini Carbon (Medium)', executor: 'Gemini Helium (High)' },
      agentMode: 'accept-edits',
      toolPermission: 'ask',
      artifactReviewPolicy: 'agent-decides',
      queuedMessages: 'send-immediately',
      allowNonWorkspaceAccess: false,
      apiToken: 'must-never-leak',
    }));
    fs.writeFileSync(path.join(omoDir, 'agy-omo.jsonc'), [
      '{',
      '  // keep this comment',
      '  "routing_strategy": "agy-native-first",',
      '  "model_profile": "neon-guide",',
      '  "orchestrator": { "planner": "Gemini Neon (High)", "executor": "Gemini Helium (High)" },',
      '  "model_profiles": {',
      '    "neon-guide": { "planner": "Gemini Neon (High)", "executor": "Gemini Helium (High)" },',
      '    "carbon-heavy": { "planner": "Gemini Carbon (High)", "executor": "Gemini Helium (High)" }',
      '  }',
      '}',
    ].join('\n'));

    const agy0 = runCfg(env, 'read', 'agy');
    assert.equal(fieldVal(agy0, 'model'), 'Orchestrator (Carbon)');
    assert.equal(fieldVal(agy0, 'routingStrategy'), 'agy-native-first');
    assert.ok(!JSON.stringify(agy0).includes('must-never-leak'));

    const agy1 = runCfg(env, 'set', 'agy', JSON.stringify({
      agentMode: 'plan',
      allowNonWorkspaceAccess: true,
      modelProfile: 'carbon-heavy',
      apiToken: 'blocked-write',
    }));
    assert.equal(fieldVal(agy1, 'agentMode'), 'plan');
    assert.equal(fieldVal(agy1, 'allowNonWorkspaceAccess'), true);
    assert.equal(fieldVal(agy1, 'planner'), 'Gemini Carbon (High)');
    assert.equal(fieldVal(agy1, 'modelProfile'), 'carbon-heavy');
    const savedAgy = JSON.parse(fs.readFileSync(path.join(agyDir, 'settings.json'), 'utf8'));
    assert.equal(savedAgy.apiToken, 'must-never-leak');
    const savedJsonc = fs.readFileSync(path.join(omoDir, 'agy-omo.jsonc'), 'utf8');
    assert.ok(savedJsonc.includes('// keep this comment'));
    assert.ok(savedJsonc.includes('"model_profile": "carbon-heavy"'));

    const cdxDir = path.join(home, '.codex');
    fs.mkdirSync(cdxDir, { recursive: true });
    fs.writeFileSync(path.join(cdxDir, 'config.toml'), [
      '# top comment',
      'model = "gpt-6.2-sol"',
      'model_reasoning_effort = "medium"',
      '',
      '[mcp_servers.demo]',
      'command = "demo-bin"',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(cdxDir, 'models_cache.json'), JSON.stringify({
      models: [{ slug: 'gpt-6.3-astra' }, { slug: 'gpt-6.2-sol' }],
    }));

    const cdx0 = runCfg(env, 'read', 'codex');
    assert.equal(fieldVal(cdx0, 'model'), 'gpt-6.2-sol');
    const cdx1 = runCfg(env, 'set', 'codex', JSON.stringify({
      model: 'gpt-6.3-astra',
      model_reasoning_effort: 'xhigh',
      approval_policy: 'never',
      service_tier: 'fast',
    }));
    assert.equal(fieldVal(cdx1, 'model'), 'gpt-6.3-astra');
    assert.equal(fieldVal(cdx1, 'model_reasoning_effort'), 'xhigh');
    assert.equal(fieldVal(cdx1, 'approval_policy'), 'never');
    assert.equal(fieldVal(cdx1, 'service_tier'), 'fast');
    const savedToml = fs.readFileSync(path.join(cdxDir, 'config.toml'), 'utf8');
    assert.ok(savedToml.includes('# top comment'));
    assert.ok(savedToml.includes('[mcp_servers.demo]\ncommand = "demo-bin"'));

    fs.writeFileSync(path.join(omoDir, 'agent', 'settings.json'), JSON.stringify({
      defaultProvider: 'chatgpt-subscription',
      defaultModel: 'gpt-6.2-sol',
      defaultThinkingLevel: 'medium',
      favoriteModels: ['chatgpt-subscription/gpt-6.2-sol'],
      compaction: { enabled: true, keepRecentTokens: 10000 },
    }));
    const omo1 = runCfg(env, 'set', 'omo', JSON.stringify({
      model: 'zai/glm-5.4',
      defaultThinkingLevel: 'high',
      compactionEnabled: false,
    }));
    assert.equal(fieldVal(omo1, 'model'), 'zai/glm-5.4');
    assert.equal(fieldVal(omo1, 'defaultThinkingLevel'), 'high');
    assert.equal(fieldVal(omo1, 'compactionEnabled'), false);
    const savedOmo = JSON.parse(fs.readFileSync(path.join(omoDir, 'agent', 'settings.json'), 'utf8'));
    assert.equal(savedOmo.defaultProvider, 'zai');
    assert.equal(savedOmo.defaultModel, 'glm-5.4');
    assert.equal(savedOmo.compaction.keepRecentTokens, 10000);

    const cldDir = path.join(home, '.claude');
    fs.mkdirSync(cldDir, { recursive: true });
    fs.writeFileSync(path.join(cldDir, 'settings.json'), JSON.stringify({ model: 'sonnet', effortLevel: 'medium' }));
    const cld1 = runCfg(env, 'set', 'claude', JSON.stringify({ model: 'opus', effortLevel: 'high' }));
    assert.equal(fieldVal(cld1, 'model'), 'opus');
    assert.equal(fieldVal(cld1, 'effortLevel'), 'high');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
