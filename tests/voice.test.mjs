import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendVoiceText, parseVoiceConfig, selectVoiceBackend, toggleVoiceInput,
} from '../mods/chat-layout/lib/voice.js';

test('appendVoiceText joins spoken text cleanly with spacing', () => {
  assert.equal(appendVoiceText('', 'hello world'), 'hello world ');
  assert.equal(appendVoiceText('Check', 'this now'), 'Check this now ');
  assert.equal(appendVoiceText('Check ', 'this now'), 'Check this now ');
  assert.equal(appendVoiceText('Keep me', '   '), 'Keep me');
});

test('parseVoiceConfig parses JSON safely and ignores broken input', () => {
  assert.deepEqual(parseVoiceConfig('{"language":"ko"}'), { language: 'ko' });
  assert.deepEqual(parseVoiceConfig('{bad json'), {});
  assert.deepEqual(parseVoiceConfig(''), {});
});

test('selectVoiceBackend prioritizes custom cmd, system dictation, and record-stt fallback', () => {
  assert.equal(selectVoiceBackend({ omarchyDictation: true, spokenly: true, voxtype: true }).name, 'omarchy-dictation');
  assert.equal(selectVoiceBackend({ spokenly: true, voxtype: true }).name, 'spokenly');
  assert.deepEqual(
    selectVoiceBackend({ recorder: 'pw-record', stt: 'whisper-cli' }),
    { kind: 'record-stt', recorder: 'pw-record', stt: 'whisper-cli', cfg: {} },
  );
  assert.equal(
    selectVoiceBackend({ recorder: 'pw-record', config: { transcribeCmd: 'my-stt {file}' } }).stt,
    'custom',
  );
  assert.equal(selectVoiceBackend({ recorder: 'pw-record' }), null);
});

test('toggleVoiceInput cycles idle -> recording -> transcribing -> idle for record-stt', async () => {
  const tasks = [];
  const view = { voiceState: 'idle', voiceBackend: null, draft: 'Hi', ta: { focus() {}, set_value(v) { view.draft = v; } } };
  const cx = {
    notify() {},
    spawn(fn) { tasks.push(fn(cx)); },
  };
  const deps = {
    appHome: () => '/tmp/demo-herdr',
    checking: () => false,
    readTextFile: async () => '',
    notify() {},
    exec: async (_bin, args) => {
      const cIdx = args.indexOf('-c');
      const script = cIdx >= 0 ? (args[cIdx + 1] || '') : (args[2] || '');
      if (script.includes('shutil.which')) return { code: 0, stdout: JSON.stringify({ recorder: 'pw-record', stt: 'whisper-cli' }) };
      if (script.includes('START_REC') || script.includes('pw-record')) return { code: 0, stdout: '1234' };
      return { code: 0, stdout: 'voice test' };
    },
  };
  toggleVoiceInput(view, cx, deps);
  await Promise.all(tasks.splice(0));
  assert.equal(view.voiceState, 'recording');

  toggleVoiceInput(view, cx, deps);
  await Promise.all(tasks.splice(0));
  assert.equal(view.voiceState, 'idle');
  assert.equal(view.draft, 'Hi voice test ');
});
