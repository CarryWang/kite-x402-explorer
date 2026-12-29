/**
 * Payment Streaming Settlement Engine
 * Handles continuous micro-payment streams, linear token release, and escrow settlement.
 */

export interface StreamChannel {
  id: string;
  sender: string;
  recipient: string;
  tokenAddress: string;
  depositAmount: bigint;
  startTime: number;
  stopTime: number;
  claimedAmount: bigint;
  isActive: boolean;
}

export class PaymentStreamingSettlement {
  private streams: Map<string, StreamChannel> = new Map();
  private creatingStreams: Set<string> = new Set();
  private claimsInProgress: Set<string> = new Set();
  private readonly verifyDeposit?: (params: Readonly<{
    id: string; sender: string; recipient: string; tokenAddress: string;
    depositAmount: bigint; durationSeconds: number; now?: number;
  }>) => boolean;

  constructor(
    verifyDeposit?: (params: Readonly<{
      id: string; sender: string; recipient: string; tokenAddress: string;
      depositAmount: bigint; durationSeconds: number; now?: number;
    }>) => boolean,
    private readonly verifyClaim?: (stream: Readonly<StreamChannel>, amount: bigint) => boolean
  ) {
    if (verifyDeposit) {
      this.verifyDeposit = (params) => {
        const streamId = params.id;
        if (this.streams.has(streamId) || this.creatingStreams.has(streamId)) {
          throw new Error('Stream channel already exists');
        }
        this.creatingStreams.add(streamId);
        try {
          return verifyDeposit.call(this, params);
        } finally {
          this.creatingStreams.delete(streamId);
        }
      };
    }
  }

  public createStream(params: {
    id: string;
    sender: string;
    recipient: string;
    tokenAddress: string;
    depositAmount: bigint;
    durationSeconds: number;
    now?: number;
  }): StreamChannel {
    // 验证和安装使用同一组资金条款，调用方在验证回调内复用参数不能改变本次流。
    params = { ...params };
    if (typeof params.id !== 'string' || params.id.trim() === '') {
      throw new Error('Stream id must be a non-empty string');
    }
    if (this.streams.has(params.id)) {
      throw new Error('Stream channel already exists');
    }
    if (typeof params.sender !== 'string' || params.sender.trim() === '' ||
        typeof params.recipient !== 'string' || params.recipient.trim() === '' ||
        typeof params.tokenAddress !== 'string' || params.tokenAddress.trim() === '') {
      throw new Error('Stream sender, recipient, and token address must be non-empty strings');
    }
    if (typeof params.depositAmount !== 'bigint') {
      throw new Error('Deposit amount must be a positive bigint');
    }
    if (params.depositAmount <= 0n) {
      throw new Error('Deposit amount must be positive');
    }
    if (typeof params.durationSeconds !== 'number' || params.durationSeconds <= 0) {
      throw new Error('Duration must be positive');
    }

    const startTime = params.now ?? Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(startTime) || startTime < 0 || !Number.isSafeInteger(params.durationSeconds) ||
        startTime > Math.floor(Date.now() / 1000)) {
      throw new Error('Stream time must be valid and cannot be in the future');
    }
    // 溢出到安全整数精度之外的结束时间会让线性归属的分母失真。
    const stopTime = startTime + params.durationSeconds;
    if (!Number.isSafeInteger(stopTime)) {
      throw new Error('Stream end time exceeds the supported range');
    }
    // 同步验证器必须明确返回true；Promise或其他真值不能作为入金批准。
    if (!this.verifyDeposit || this.verifyDeposit({ ...params }) !== true) {
      throw new Error('Stream deposit verification failed');
    }

    const stream: StreamChannel = {
      id: params.id,
      sender: params.sender.toLowerCase(),
      recipient: params.recipient.toLowerCase(),
      tokenAddress: params.tokenAddress.toLowerCase(),
      depositAmount: params.depositAmount,
      startTime,
      stopTime,
      claimedAmount: 0n,
      isActive: true,
    };

    this.streams.set(stream.id, stream);
    return { ...stream };
  }

  public getStream(id: string): StreamChannel | undefined {
    const stream = this.streams.get(id);
    return stream && { ...stream };
  }

  public calculateAvailableBalance(id: string, nowSeconds?: number): bigint {
    const stream = this.streams.get(id);
    if (!stream || !stream.isActive) return 0n;

    const now = nowSeconds ?? Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(now) || now < 0) {
      throw new Error('Claim time must be a nonnegative safe integer');
    }
    if (now > Math.floor(Date.now() / 1000)) {
      throw new Error('Claim time cannot be in the future');
    }
    if (now <= stream.startTime) return 0n;

    if (now >= stream.stopTime) {
      return stream.depositAmount - stream.claimedAmount;
    }

    const elapsed = BigInt(now - stream.startTime);
    const totalDuration = BigInt(stream.stopTime - stream.startTime);
    const totalVested = (stream.depositAmount * elapsed) / totalDuration;

    return totalVested > stream.claimedAmount ? totalVested - stream.claimedAmount : 0n;
  }

  public claim(id: string, amount: bigint, nowSeconds?: number): { claimed: bigint; remainingBalance: bigint } {
    const stream = this.streams.get(id);
    if (!stream) throw new Error('Stream not found');
    if (!stream.isActive) throw new Error('Stream is closed');
    if (this.claimsInProgress.has(id)) throw new Error('Stream claim already in progress');
    if (typeof amount !== 'bigint' || amount <= 0n) {
      throw new Error('Claim amount must be a positive bigint');
    }

    const available = this.calculateAvailableBalance(id, nowSeconds);
    if (amount > available) {
      throw new Error('Insufficient claimable balance');
    }
    this.claimsInProgress.add(id);
    try {
      // 不等待或转换返回值，避免未完成的验证提前改变本地可领取余额。
      if (!this.verifyClaim || this.verifyClaim({ ...stream }, amount) !== true) {
        throw new Error('Stream claim verification failed');
      }

      stream.claimedAmount += amount;
      const remainingBalance = stream.depositAmount - stream.claimedAmount;

      if (remainingBalance === 0n) {
        stream.isActive = false;
      }

      return { claimed: amount, remainingBalance };
    } finally {
      this.claimsInProgress.delete(id);
    }
  }
}
