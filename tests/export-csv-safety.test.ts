import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCsv } from '../src/components/common/ExportCsvButton.js';

test('buildCsv does not leak inherited Object.prototype properties for sparse rows', () => {
  const csv = buildCsv([
    { constructor: 'custom-ctor', toString: 'custom-str', amount: 10 },
    { amount: 25 },
  ]);

  const lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '"constructor","toString","amount"');
  assert.equal(lines[1], '"custom-ctor","custom-str","10"');
  assert.equal(lines[2], '"","","25"');
  assert.doesNotMatch(lines[2]!, /native code|function Object/i);
});

test('buildCsv neutralizes spreadsheet formulas from non-string objects while preserving numeric values', () => {
  const formulaObject = { toString: () => '=HYPERLINK("https://evil.invalid")' };
  const tabObject = { toString: () => '\t+1+1' };

  const csv = buildCsv([
    {
      label: formulaObject,
      note: tabObject,
      delta: -42,
      wei: -100n,
    },
  ]);

  const [, dataLine] = csv.split('\r\n');
  assert.equal(
    dataLine,
    '"\'=HYPERLINK(""https://evil.invalid"")","\'\t+1+1","-42","-100"',
  );
});

test('buildCsv neutralizes formulas hidden behind leading control characters', () => {
  const csv = buildCsv([
    {
      nul: '\u0000=1+1',
      bell: '\u0007@SUM(A1:A2)',
      unitSeparator: '\u001f-cmd|\' /c calc\'!A0',
      verticalTab: '\u000b+2+2',
      printable: 'plain text',
    },
  ]);

  const [, dataLine] = csv.split('\r\n');
  assert.equal(
    dataLine,
    '"\'\u0000=1+1","\'\u0007@SUM(A1:A2)","\'\u001f-cmd|\' /c calc\'!A0","\'\u000b+2+2","plain text"',
  );
});
