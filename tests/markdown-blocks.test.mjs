import assert from 'node:assert/strict';
import test from 'node:test';
import {
  codeBlockWidth, computeColumnWidths, computeUserBubbleMaxWidth, displayWidth,
  splitMarkdownBlocks, splitTableCells, tableTotalWidth, wrapLongTokens, wrapMarkdownProse,
} from '../mods/chat-layout/lib/markdown-blocks.js';

test('splitTableCells handles escaped pipes and outer delimiters', () => {
  assert.deepEqual(splitTableCells('| A | B \\| C | D |'), ['A', 'B | C', 'D']);
});

test('splitMarkdownBlocks separates prose, GFM tables, and fenced code blocks', () => {
  const md = [
    'Intro paragraph.',
    '',
    '| Name | Status | Score |',
    '| :--- | :---: | ---: |',
    '| Alpha | 완료 | 98 |',
    '| Beta | 대기 | 7 |',
    '',
    '```txt',
    '| not | a | table |',
    '| --- | - | ----- |',
    '| x | y | z |',
    '```',
    '',
    'Outro.',
  ].join('\n');

  const blocks = splitMarkdownBlocks(md);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].type, 'markdown');
  assert.equal(blocks[1].type, 'table');
  assert.deepEqual(blocks[1].headers, ['Name', 'Status', 'Score']);
  assert.deepEqual(blocks[1].aligns, ['left', 'center', 'right']);
  assert.equal(blocks[1].rows.length, 2);
  assert.equal(blocks[2].type, 'code');
  assert.equal(blocks[2].lang, 'txt');
  assert.match(blocks[2].code, /not \| a \| table/);
  assert.equal(blocks[3].type, 'markdown');
  assert.equal(blocks[3].text, 'Outro.');
});

test('splitMarkdownBlocks captures unclosed streaming code fences', () => {
  const blocks = splitMarkdownBlocks('Before\n\n```js\nconst x = 1;');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'markdown');
  assert.deepEqual(blocks[1], { type: 'code', lang: 'js', code: 'const x = 1;' });
});

test('displayWidth and computeColumnWidths account for CJK double-width glyphs', () => {
  assert.equal(displayWidth('abc'), 3);
  assert.ok(displayWidth('한글') > displayWidth('ab'));
  const widths = computeColumnWidths(['항목', 'Val'], [['매우 긴 한글 설명', '1']]);
  assert.equal(widths.length, 2);
  assert.ok(widths[0] > widths[1]);
  assert.equal(tableTotalWidth(widths), widths[0] + widths[1]);
});

test('wrapLongTokens inserts soft break opportunities only in long unbroken tokens', () => {
  assert.equal(wrapLongTokens('short words stay'), 'short words stay');
  const wrappedPath = wrapLongTokens('packages/features/lib/src/routing/very_long_handler_name.dart');
  assert.ok(wrappedPath.includes('\u200B'));
  assert.equal(wrappedPath.replace(/\u200B/g, ''), 'packages/features/lib/src/routing/very_long_handler_name.dart');
  const wrappedRaw = wrapLongTokens('a'.repeat(60), 20);
  assert.equal(wrappedRaw.split('\u200B').length, 3);
});

test('codeBlockWidth and computeUserBubbleMaxWidth clamp cleanly', () => {
  assert.equal(codeBlockWidth('hi'), 240);
  assert.ok(codeBlockWidth('x'.repeat(120)) > codeBlockWidth('short'));
  assert.equal(codeBlockWidth('x'.repeat(1000)), 2400);
  assert.equal(computeUserBubbleMaxWidth(0), 620);
  assert.equal(computeUserBubbleMaxWidth(200), 180);
  assert.equal(computeUserBubbleMaxWidth(440), 340);
  assert.equal(computeUserBubbleMaxWidth(1200), 620);
});

test('wrapMarkdownProse preserves link URLs and wraps bare URLs and inline code', () => {
  assert.equal(wrapMarkdownProse('hello world'), 'hello world');
  const longUrl = 'https://example.com/very/long/path/segment/that/exceeds/threshold/item?foo=bar';
  const bare = wrapMarkdownProse(`See ${longUrl} now`, 28);
  assert.ok(bare.includes(`](${longUrl})`));
  assert.ok(bare.slice(0, bare.indexOf('](')).includes('\u200B'));

  const mdLink = wrapMarkdownProse(`[very_long_clickable_label_name_here](${longUrl})`, 20);
  assert.ok(mdLink.endsWith(`](${longUrl})`));
  assert.ok(mdLink.slice(0, mdLink.indexOf('](')).includes('\u200B'));

  const inlineCode = wrapMarkdownProse('Run `packages/features/lib/src/very_long_filename_here.js`', 20);
  assert.ok(inlineCode.includes('\u200B'));
  assert.equal(inlineCode.replace(/\u200B/g, ''), 'Run `packages/features/lib/src/very_long_filename_here.js`');
});
