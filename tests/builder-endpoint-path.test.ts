import assert from 'node:assert/strict';
import test from 'node:test';
import {nextBuilderEndpointPath} from '../src/lib/builder-endpoint-path.js';

const routes = (...paths: string[]) => paths.map(path => ({path}));

test('empty and ordinary endpoint lists keep the established numbering', () => {
  assert.equal(nextBuilderEndpointPath([]), '/v1/endpoint-1');
  assert.equal(nextBuilderEndpointPath(routes('/v1/resource')), '/v1/endpoint-2');
  assert.equal(nextBuilderEndpointPath(routes('/v1/resource','/v1/endpoint-2')), '/v1/endpoint-3');
});

test('removing a middle endpoint does not reuse a retained default path', () => {
  assert.equal(nextBuilderEndpointPath(routes('/v1/resource','/v1/endpoint-3')), '/v1/endpoint-4');
  assert.equal(nextBuilderEndpointPath(routes('/v1/endpoint-2','/v1/endpoint-3')), '/v1/endpoint-4');
});

test('manually reserved consecutive candidates are skipped regardless of method', () => {
  const endpoints = [
    {method:'POST',path:'/v1/endpoint-4'},
    {method:'GET',path:'/v1/endpoint-5'},
    {method:'DELETE',path:'/v1/endpoint-6'},
  ];
  assert.equal(nextBuilderEndpointPath(endpoints), '/v1/endpoint-7');
});

test('custom paths and high suffixes do not unnecessarily change normal defaults', () => {
  assert.equal(nextBuilderEndpointPath(routes('/v1/custom')), '/v1/endpoint-2');
  assert.equal(nextBuilderEndpointPath(routes('/v1/endpoint-1000')), '/v1/endpoint-2');
  assert.equal(nextBuilderEndpointPath(routes('/v1/endpoint-02')), '/v1/endpoint-2');
});

test('existing routes and caller-authored duplicates are not modified', () => {
  const endpoints = Object.freeze([
    Object.freeze({path:'/v1/endpoint-2',method:'POST',price_usd:'0.125'}),
    Object.freeze({path:'/v1/endpoint-2',method:'GET',price_usd:'0.250'}),
  ]);
  const before = structuredClone(endpoints);
  assert.equal(nextBuilderEndpointPath(endpoints), '/v1/endpoint-3');
  assert.deepEqual(endpoints, before);
});

test('repeated insertions, deletions and manual path edits always append a fresh path', () => {
  let endpoints = routes('/v1/resource');
  for (let step=0; step<64; step++) {
    if (step % 3 === 0 && endpoints.length > 1) endpoints.splice(1,1);
    if (step % 7 === 0) endpoints[0] = {path:`/v1/endpoint-${endpoints.length+1}`};
    const before = structuredClone(endpoints);
    const path = nextBuilderEndpointPath(endpoints);
    assert.ok(!before.some(endpoint => endpoint.path === path), `new path is occupied at step ${step}`);
    assert.match(path, /^\/v1\/endpoint-[1-9][0-9]*$/);
    assert.deepEqual(endpoints,before);
    endpoints.push({path});
  }
});
