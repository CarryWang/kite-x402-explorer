import { expect, test } from '@playwright/test';
import { runProofRecordDetails } from '../browser/proof-record-details.mjs';

test('proof records expose named disclosure state and controlled details', async ({ page, baseURL }) => {
  // 默认生产浏览器检查复用全部六场景；不能只把失败留在手工报告中。
  const result = await runProofRecordDetails(page, baseURL!);
  expect(result.pageErrors).toEqual([]);
  expect(result.forbiddenCalls).toBe(0);
  expect(result.results.filter((row: { passed: boolean }) => !row.passed)).toEqual([]);
  expect(result.passed).toBe(6);
});
