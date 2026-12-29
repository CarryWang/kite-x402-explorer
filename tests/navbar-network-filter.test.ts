import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Navbar, type NavTab } from '../src/components/common/Navbar.tsx';

const labels = ['All', 'Testnet (pieUSD)', 'Mainnet (USDC.e)'] as const;

function renderNetworkFilter(selectedNetwork: 'all' | 'testnet' | 'mainnet'): string {
  const html = renderToStaticMarkup(
    React.createElement(Navbar, {
      activeTab: 'directory' as NavTab,
      onSelectTab: () => {},
      selectedNetwork,
      onSelectNetwork: () => {},
    })
  );
  const group = html.match(/<div role="group" aria-label="Network filter"[^>]*>[\s\S]*?<\/div>/)?.[0];
  assert.ok(group, 'the network filter must be exposed as a named group');
  return group;
}

function buttonsFor(group: string): string[] {
  return group.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
}

function buttonFor(group: string, label: string): string {
  const button = buttonsFor(group).find((markup) => markup.includes(`>${label}<`));
  assert.ok(button, `missing ${label} button`);
  return button;
}

test('network filter exposes the selected network as a pressed toggle button', () => {
  for (const selected of ['all', 'testnet', 'mainnet'] as const) {
    const group = renderNetworkFilter(selected);
    assert.equal(buttonsFor(group).length, labels.length);
    for (const label of labels) {
      const active = label === (selected === 'all' ? 'All' : selected === 'testnet' ? 'Testnet (pieUSD)' : 'Mainnet (USDC.e)');
      const button = buttonFor(group, label);
      assert.match(button, /type="button"/, label);
      assert.match(button, new RegExp(`aria-pressed="${active ? 'true' : 'false'}"`), `${label} while ${selected} is selected`);
    }
  }
});

test('network filter keeps every option visible with its original label', () => {
  const all = renderNetworkFilter('all');
  const testnet = renderNetworkFilter('testnet');
  for (const label of labels) {
    assert.ok(buttonFor(all, label).includes(`>${label}</button>`), label);
    assert.ok(buttonFor(testnet, label).includes(`>${label}</button>`), label);
  }
});
