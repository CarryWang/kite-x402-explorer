import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ServiceDetailModal} from '../src/components/directory/ServiceDetailModal.tsx';
import {INITIAL_SERVICES} from '../src/services/sample-services.ts';
import type {ServiceHealthStatus} from '../src/types/health.ts';

const service = INITIAL_SERVICES[0];
const healthy: ServiceHealthStatus = {
  serviceName:service.name, status:'healthy', latencyMs:12, httpStatus:200,
  networkMatched:true, assetMatched:true, facilitatorReachable:true,
  lastCheckedAt:'2026-12-01T00:00:00Z', endpointChecked:new URL('/healthz',service.base_url!).href,
};

function render(health?: ServiceHealthStatus | null) {
  return renderToStaticMarkup(React.createElement(ServiceDetailModal, {
    service, health, onClose:() => {}, onOpenPlayground:() => {},
  }));
}

function fields(html: string) {
  // 从实际组件输出读取两个相邻观测项，避免只验证未接入页面的状态模型。
  const network = html.match(/NETWORK INTEGRITY([\s\S]*?)FACILITATOR LINK/)?.[1];
  const facilitator = html.match(/FACILITATOR LINK([\s\S]*?)ROUNDTRIP LATENCY/)?.[1];
  assert.ok(network && facilitator);
  return {network, facilitator};
}

test('missing health never renders positive network or facilitator evidence', () => {
  for (const health of [undefined, null]) {
    const result = fields(render(health));
    assert.doesNotMatch(result.network, /--accent-emerald/);
    assert.match(result.network, /Not verified/);
    assert.doesNotMatch(result.facilitator, />Reachable</);
    assert.match(result.facilitator, /Not verified/);
  }
});

test('unprobed entries cannot use placeholder flags as verified observations', () => {
  const result = fields(render({...healthy, status:'unprobed', httpStatus:null}));
  assert.doesNotMatch(result.network, /--accent-emerald/);
  assert.match(result.network, /Not verified/);
  assert.doesNotMatch(result.facilitator, />Reachable</);
  assert.match(result.facilitator, /Not verified/);
});

test('a failed probe does not advertise a reachable facilitator', () => {
  const result = fields(render({...healthy, status:'down', httpStatus:503,
    networkMatched:false, assetMatched:false, facilitatorReachable:false}));
  assert.doesNotMatch(result.facilitator, />Reachable</);
  assert.match(result.facilitator, /Not verified/);
  assert.match(result.network, /Not verified/);
});

test('degraded observations display network and facilitator evidence independently', () => {
  const networkOnly = fields(render({...healthy, status:'degraded', facilitatorReachable:false}));
  assert.match(networkOnly.network, /--accent-emerald/);
  assert.match(networkOnly.network, new RegExp(service.network));
  assert.doesNotMatch(networkOnly.facilitator, />Reachable</);
  assert.match(networkOnly.facilitator, /Not verified/);

  const facilitatorOnly = fields(render({...healthy, status:'degraded', networkMatched:false}));
  assert.doesNotMatch(facilitatorOnly.network, /--accent-emerald/);
  assert.match(facilitatorOnly.network, /Not verified/);
  assert.match(facilitatorOnly.facilitator, />Reachable</);
});

test('verified observations preserve positive network and facilitator indicators', () => {
  const result = fields(render(healthy));
  assert.match(result.network, /--accent-emerald/);
  assert.match(result.network, new RegExp(service.network));
  assert.match(result.facilitator, />Reachable</);
  assert.doesNotMatch(result.network + result.facilitator, /Not verified/);
});

test('closing the detail dialog still renders nothing', () => {
  assert.equal(renderToStaticMarkup(React.createElement(ServiceDetailModal, {
    service:null, health:healthy, onClose:() => {}, onOpenPlayground:() => {},
  })), '');
});

test('old and unavailable checks cannot display current latency or positive verification flags', () => {
  for (const status of ['stale', 'unavailable'] as const) {
    const html = render({...healthy, status});
    const {network, facilitator} = fields(html);
    assert.match(network, /Not verified/);
    assert.match(facilitator, /Not verified/);
    assert.doesNotMatch(html, /12ms|>Reachable</);
    assert.match(html, status === 'stale' ? /Stale/ : /Probe unavailable/);
  }
});
