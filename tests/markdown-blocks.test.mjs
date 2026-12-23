import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeColumnWidths, displayWidth, splitMarkdownBlocks, splitTableCells,
} from '../mods/chat-layout/lib/markdown-blocks.js';

test('splitTableCells handles escaped pipes and outer delimiters', () => {
  assert.deepEqual(splitTableCells('| A | B \\| C | D |'), ['A', 'B | C', 'D']);
});

test('splitMarkdownBlocks separates prose, GFM tables, and ignores fenced code pipes', () => {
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
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'markdown');
  assert.equal(blocks[1].type, 'table');
  assert.deepEqual(blocks[1].headers, ['Name', 'Status', 'Score']);
  assert.deepEqual(blocks[1].aligns, ['left', 'center', 'right']);
  assert.equal(blocks[1].rows.length, 2);
  assert.equal(blocks[2].type, 'markdown');
  assert.match(blocks[2].text, /not \| a \| table/);
});

test('displayWidth and computeColumnWidths account for CJK double-width glyphs', () => {
  assert.equal(displayWidth('abc'), 3);
  assert.ok(displayWidth('한글') > displayWidth('ab'));
  const widths = computeColumnWidths(['항목', 'Val'], [['매우 긴 한글 설명', '1']]);
  assert.equal(widths.length, 2);
  assert.ok(widths[0] > widths[1]);
});
