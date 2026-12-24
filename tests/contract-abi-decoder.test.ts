import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { encodeFunctionData, type Abi } from 'viem';
import { ContractAbiDecoder } from '../src/components/contracts/ContractAbiDecoder.js';

const OVERLOADED_ABI = [
  {
    type: 'function',
    name: 'pay',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'recipient', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'pay',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'recipient', type: 'address' },
      { name: '', type: 'bytes32' },
    ],
    outputs: [],
  },
] as const satisfies Abi;

test('ContractAbiDecoder displays named ABI parameter labels, types, and full-value title attributes', () => {
  const recipient = '0x1111111111111111111111111111111111111111';
  const data = encodeFunctionData({
    abi: OVERLOADED_ABI,
    functionName: 'pay',
    args: [recipient, 5000000n],
  });

  const html = renderToStaticMarkup(React.createElement(ContractAbiDecoder, { abi: OVERLOADED_ABI, data }));
  assert.match(html, /recipient \(address\):/);
  assert.match(html, /amount \(uint256\):/);
  assert.match(html, new RegExp(`title="${recipient}"`));
  assert.match(html, /title="5000000"/);
});

test('ContractAbiDecoder resolves overloaded selectors and falls back cleanly for unnamed ABI inputs', () => {
  const recipient = '0x2222222222222222222222222222222222222222';
  const memo = `0x${'ab'.repeat(32)}` as const;
  const data = encodeFunctionData({
    abi: OVERLOADED_ABI,
    functionName: 'pay',
    args: [recipient, memo],
  });

  const html = renderToStaticMarkup(React.createElement(ContractAbiDecoder, { abi: OVERLOADED_ABI, data }));
  assert.match(html, /recipient \(address\):/);
  assert.match(html, /Argument 2 \(bytes32\):/);
  assert.match(html, new RegExp(`title="${memo}"`));
});
