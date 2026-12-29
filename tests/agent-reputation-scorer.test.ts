import { describe, it, expect } from './vitest-compat.js';
import { AgentReputationScorer } from '../src/lib/agent-reputation-scorer';

const agent = (digit: string) => `0x${digit.repeat(40)}` as const;

describe('AgentReputationScorer', () => {
  it('calculates trusted tier for high success and low latency agents', () => {
    const report = AgentReputationScorer.calculateReputation({
      agentAddress: agent('1'),
      totalExecutions: 100,
      successfulSettlements: 98,
      failedSettlements: 2,
      disputeCount: 0,
      averageLatencyMs: 150,
    });

    expect(report.tier).toBe('TRUSTED');
    expect(report.score).toBeGreaterThanOrEqual(85);
    expect(report.penaltyMultiplier).toBe(0.8);
  });

  it('downgrades to probationary for frequent disputes', () => {
    const report = AgentReputationScorer.calculateReputation({
      agentAddress: agent('2'),
      totalExecutions: 50,
      successfulSettlements: 35,
      failedSettlements: 15,
      disputeCount: 8,
      averageLatencyMs: 800,
    });

    expect(report.tier).toBe('PROBATIONARY');
    expect(report.penaltyMultiplier).toBe(1.5);
  });

  it('rejects settlement counts that exceed total executions', () => {
    expect(() => AgentReputationScorer.calculateReputation({
      agentAddress: agent('3'), totalExecutions: 1, successfulSettlements: 2,
      failedSettlements: 0, disputeCount: 0, averageLatencyMs: 0,
    })).toThrow();
  });

  it('does not trust a single successful execution', () => {
    const report = AgentReputationScorer.calculateReputation({
      agentAddress: agent('4'), totalExecutions: 1, successfulSettlements: 1,
      failedSettlements: 0, disputeCount: 0, averageLatencyMs: 100,
    });
    expect(report.tier === 'TRUSTED').toBe(false);
  });

  it('rejects malformed or zero agent addresses', () => {
    for (const agentAddress of [
      '',
      '0xAgent001',
      '0x1234',
      '0x' + 'g'.repeat(40),
      '0x' + '1'.repeat(39),
      '0x' + '1'.repeat(41),
      '0x' + '0'.repeat(40),
      undefined as unknown as string,
    ]) {
      expect(() => AgentReputationScorer.calculateReputation({
        agentAddress, totalExecutions: 1, successfulSettlements: 1,
        failedSettlements: 0, disputeCount: 0, averageLatencyMs: 100,
      })).toThrow(/agent address/i);
    }
  });

  it('reports an empty history with a score inside the STANDARD tier band', () => {
    const report = AgentReputationScorer.calculateReputation({
      agentAddress: agent('5'), totalExecutions: 0, successfulSettlements: 0,
      failedSettlements: 0, disputeCount: 0, averageLatencyMs: 0,
    });
    expect(report.tier).toBe('STANDARD');
    expect(report.score).toBeGreaterThanOrEqual(60);
    expect(report.score).toBeLessThan(85);
    expect(report.penaltyMultiplier).toBe(1.0);
    expect(report.successRate).toBe(0);
    expect(report.disputeRate).toBe(0);
  });
});
