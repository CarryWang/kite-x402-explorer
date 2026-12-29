import { expect, test } from '@playwright/test';
import { runPlaygroundDirectoryRefresh } from '../browser/playground-directory-refresh.mjs';

test('playground follows the refreshed demo directory snapshot', async ({ page, baseURL }) => {
  // 复用同一真实页面回归，失败不能只留在手工脚本或独立验证分支。
  const result = await runPlaygroundDirectoryRefresh(page, baseURL!);
  expect(result.pageErrors).toEqual([]);
  expect(result.forbiddenCalls).toBe(0);
  expect(result.results.filter((row: { passed: boolean }) => !row.passed)).toEqual([]);
  expect(result.passed).toBe(7);
});
