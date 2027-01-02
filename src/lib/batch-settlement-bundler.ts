import { keccak256, stringToHex, isAddress } from 'viem';

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && isAddress(value, { strict: false }) && !ZERO_ADDRESS_PATTERN.test(value);
}

export interface BundledReceipt {
  receiptId: string;
  payer: `0x${string}`;
  recipient: `0x${string}`;
  tokenAddress: `0x${string}`;
  amount: bigint;
  nonce: `0x${string}`;
  signature: `0x${string}`;
  timestamp: number;
}

export interface NetBalanceSummary {
  agent: `0x${string}`;
  tokenAddress: `0x${string}`;
  netAmount: bigint; // positive: net recipient (+), negative: net payer (-)
  totalSent: bigint;
  totalReceived: bigint;
}

export interface BilateralNetTransfer {
  payer: `0x${string}`;
  recipient: `0x${string}`;
  amount: bigint;
}

export interface GasSavingsEstimate {
  individualTxEstimatedGas: bigint;
  bundledTxEstimatedGas: bigint;
  gasSavedWei: bigint;
  savingsPercentage: number;
}

export interface SettlementBundle {
  bundleId: string;
  tokenAddress: `0x${string}`;
  receipts: BundledReceipt[];
  receiptCount: number;
  totalVolume: bigint;
  merkleRoot: `0x${string}`;
  netTransfers: BilateralNetTransfer[];
  gasSavings: GasSavingsEstimate;
  status: 'pending' | 'settled' | 'rejected';
  createdAt: number;
  settledAt?: number;
  settlementTxHash?: `0x${string}`;
}

export interface ReceiptInclusionProof {
  receiptId: string;
  receipt: BundledReceipt;
  receiptHash: `0x${string}`;
  leafIndex: number;
  auditPath: `0x${string}`[];
  merkleRoot: `0x${string}`;
}

/**
 * Computes deterministic cryptographic hash for an individual x402 payment receipt.
 */
export function hashReceipt(receipt: BundledReceipt): `0x${string}` {
  if (!receipt || typeof receipt !== 'object') {
    throw new Error('Invalid receipt payload');
  }
  if (!isAddress(receipt.payer, { strict: false })) {
    throw new Error(`Invalid payer address: ${receipt.payer}`);
  }
  if (!isAddress(receipt.recipient, { strict: false })) {
    throw new Error(`Invalid recipient address: ${receipt.recipient}`);
  }
  if (!isAddress(receipt.tokenAddress, { strict: false })) {
    throw new Error(`Invalid token contract address: ${receipt.tokenAddress}`);
  }
  if (typeof receipt.amount !== 'bigint' || receipt.amount <= 0n) {
    throw new Error(`Payment amount must be strictly positive, received ${String(receipt.amount)}`);
  }
  if (typeof receipt.nonce !== 'string' || !receipt.nonce.startsWith('0x') || receipt.nonce.length < 3) {
    throw new Error(`Invalid receipt nonce format: ${String(receipt.nonce)}`);
  }
  if (typeof receipt.signature !== 'string' || !receipt.signature.startsWith('0x') || receipt.signature.length < 3) {
    throw new Error(`Invalid receipt signature format: ${String(receipt.signature)}`);
  }
  if (!Number.isSafeInteger(receipt.timestamp) || receipt.timestamp < 0) {
    throw new Error(`Invalid receipt timestamp: ${String(receipt.timestamp)}`);
  }

  // Bind the proof to the receipt identity and the authorization supplied by its issuer.
  const payload = [
    receipt.receiptId,
    receipt.payer.toLowerCase(),
    receipt.recipient.toLowerCase(),
    receipt.tokenAddress.toLowerCase(),
    receipt.amount.toString(),
    receipt.nonce.toLowerCase(),
    receipt.signature.toLowerCase(),
    receipt.timestamp.toString(),
  ].join(':');

  if (!isNonZeroAddress(receipt.payer)) {
    throw new Error(`Invalid payer address: ${receipt.payer}`);
  }
  if (!isNonZeroAddress(receipt.recipient)) {
    throw new Error(`Invalid recipient address: ${receipt.recipient}`);
  }
  if (!isNonZeroAddress(receipt.tokenAddress)) {
    throw new Error(`Invalid token contract address: ${receipt.tokenAddress}`);
  }

  return keccak256(stringToHex(payload));
}

/**
 * Combines two 32-byte hashes into a parent Merkle node with lexicographical ordering.
 */
export function combineMerklePair(a: `0x${string}`, b: `0x${string}`): `0x${string}` {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const [first, second] = left < right ? [left, right] : [right, left];
  return keccak256(stringToHex(`${first}:${second}`));
}

/**
 * Computes the Merkle root of a sequence of receipt hashes.
 */
export function computeReceiptMerkleRoot(receiptHashes: `0x${string}`[]): `0x${string}` {
  if (receiptHashes.length === 0) {
    throw new Error('Cannot compute Merkle root of an empty receipt list');
  }

  let layer = receiptHashes.map((hash) => hash.toLowerCase() as `0x${string}`);
  while (layer.length > 1) {
    const nextLayer: `0x${string}`[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        nextLayer.push(combineMerklePair(layer[i], layer[i + 1]));
      } else {
        // Odd node duplicated to balance the tree
        nextLayer.push(combineMerklePair(layer[i], layer[i]));
      }
    }
    layer = nextLayer;
  }

  return layer[0];
}

/**
 * Calculates net debit/credit balance for each participating agent across all receipts.
 * Every receipt must settle in the same token: raw atomic amounts of different tokens
 * cannot be netted against each other.
 */
export function calculateNetBalances(receipts: BundledReceipt[]): Map<string, NetBalanceSummary> {
  if (!Array.isArray(receipts)) {
    throw new Error('Receipts must be an array');
  }
  for (const receipt of receipts) {
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
      throw new Error('Invalid receipt payload');
    }
    if (!isNonZeroAddress(receipt.payer)) {
      throw new Error(`Invalid payer address: ${receipt.payer}`);
    }
    if (!isNonZeroAddress(receipt.recipient)) {
      throw new Error(`Invalid recipient address: ${receipt.recipient}`);
    }
    if (!isNonZeroAddress(receipt.tokenAddress)) {
      throw new Error(`Invalid token contract address: ${receipt.tokenAddress}`);
    }
    if (typeof receipt.amount !== 'bigint' || receipt.amount <= 0n) {
      throw new Error(`Payment amount must be strictly positive, received ${String(receipt.amount)}`);
    }
  }
  const summaries = new Map<string, NetBalanceSummary>();
  let tokenAddress: string | undefined;

  for (const receipt of receipts) {
    if (tokenAddress === undefined) {
      tokenAddress = receipt.tokenAddress.toLowerCase();
    } else if (receipt.tokenAddress.toLowerCase() !== tokenAddress) {
      throw new Error('All receipts must use the same token address to net balances');
    }
    const payerKey = receipt.payer.toLowerCase();
    const recipientKey = receipt.recipient.toLowerCase();

    // Initialize payer entry if missing
    if (!summaries.has(payerKey)) {
      summaries.set(payerKey, {
        agent: receipt.payer,
        tokenAddress: receipt.tokenAddress,
        netAmount: 0n,
        totalSent: 0n,
        totalReceived: 0n,
      });
    }

    // Initialize recipient entry if missing
    if (!summaries.has(recipientKey)) {
      summaries.set(recipientKey, {
        agent: receipt.recipient,
        tokenAddress: receipt.tokenAddress,
        netAmount: 0n,
        totalSent: 0n,
        totalReceived: 0n,
      });
    }

    const payer = summaries.get(payerKey)!;
    payer.netAmount -= receipt.amount;
    payer.totalSent += receipt.amount;

    const recipient = summaries.get(recipientKey)!;
    recipient.netAmount += receipt.amount;
    recipient.totalReceived += receipt.amount;
  }

  return summaries;
}

/**
 * Resolves net debit/credit balances into a minimal set of bilateral on-chain transfers.
 * Uses a greedy matching algorithm between debtors and creditors.
 */
export function resolveBilateralNetTransfers(
  netBalances: Map<string, NetBalanceSummary>
): BilateralNetTransfer[] {
  const debtors: { agent: `0x${string}`; balance: bigint }[] = [];
  const creditors: { agent: `0x${string}`; balance: bigint }[] = [];

  for (const summary of netBalances.values()) {
    if (summary.netAmount < 0n) {
      debtors.push({ agent: summary.agent, balance: -summary.netAmount });
    } else if (summary.netAmount > 0n) {
      creditors.push({ agent: summary.agent, balance: summary.netAmount });
    }
  }

  debtors.sort((a, b) => (b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : 0));
  creditors.sort((a, b) => (b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : 0));

  const transfers: BilateralNetTransfer[] = [];
  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];

    const transferAmount = debtor.balance < creditor.balance ? debtor.balance : creditor.balance;
    if (transferAmount > 0n) {
      transfers.push({
        payer: debtor.agent,
        recipient: creditor.agent,
        amount: transferAmount,
      });
    }

    debtor.balance -= transferAmount;
    creditor.balance -= transferAmount;

    if (debtor.balance === 0n) dIdx++;
    if (creditor.balance === 0n) cIdx++;
  }

  return transfers;
}

/**
 * Calculates estimated gas overhead reduction by aggregating receipts into a single batch.
 */
export function computeAmortizedGasSavings(
  receiptCount: number,
  netTransferCount: number,
  baseTxGas: bigint = 21000n,
  perTransferGas: bigint = 65000n
): GasSavingsEstimate {
  // Reject malformed inputs instead of returning negative gas estimates or throwing from BigInt().
  if (!Number.isSafeInteger(receiptCount) || receiptCount < 0 ||
      !Number.isSafeInteger(netTransferCount) || netTransferCount < 0) {
    throw new RangeError('Receipt and net transfer counts must be non-negative safe integers');
  }
  if (typeof baseTxGas !== 'bigint' || baseTxGas < 0n ||
      typeof perTransferGas !== 'bigint' || perTransferGas < 0n) {
    throw new RangeError('Gas parameters must be non-negative bigints');
  }
  // Individual execution: each receipt requires a distinct standard on-chain transfer
  const individualTxEstimatedGas = BigInt(receiptCount) * (baseTxGas + perTransferGas);

  // Bundled execution: single transaction overhead + batched transfer calls + Merkle root commitment
  const merkleRootCommitGas = 20000n;
  const bundledTxEstimatedGas =
    baseTxGas + merkleRootCommitGas + BigInt(netTransferCount) * (perTransferGas / 2n + 5000n);

  const gasSavedWei =
    individualTxEstimatedGas > bundledTxEstimatedGas
      ? individualTxEstimatedGas - bundledTxEstimatedGas
      : 0n;

  const savingsPercentage =
    individualTxEstimatedGas > 0n
      ? Number((gasSavedWei * 10000n) / individualTxEstimatedGas) / 100
      : 0;

  return {
    individualTxEstimatedGas,
    bundledTxEstimatedGas,
    gasSavedWei,
    savingsPercentage,
  };
}

/**
 * Creates and validates an aggregated settlement bundle from individual x402 payment receipts.
 */
export function createSettlementBundle(params: {
  bundleId: string;
  receipts: BundledReceipt[];
  tokenAddress: `0x${string}`;
  baseTxGas?: bigint;
  perTransferGas?: bigint;
  /** Trusted EIP-3009 verifier supplied by the settlement integration. */
  verifyReceiptAuthorization: (receipt: BundledReceipt) => boolean;
}): SettlementBundle {
  const { bundleId, receipts: suppliedReceipts, tokenAddress, baseTxGas, perTransferGas, verifyReceiptAuthorization } = params;
  // 在执行回调前固定批次成员及每条授权，哈希、金额和返回值始终使用同一快照。
  const receipts = Array.isArray(suppliedReceipts)
    ? suppliedReceipts.map((receipt) => {
        if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
          throw new Error('Invalid receipt payload');
        }
        if (!isNonZeroAddress(receipt.payer)) {
          throw new Error(`Invalid payer address: ${receipt.payer}`);
        }
        if (!isNonZeroAddress(receipt.recipient)) {
          throw new Error(`Invalid recipient address: ${receipt.recipient}`);
        }
        if (!isNonZeroAddress(receipt.tokenAddress)) {
          throw new Error(`Invalid token contract address: ${receipt.tokenAddress}`);
        }
        return { ...receipt };
      })
    : undefined;

  if (!bundleId || bundleId.trim().length === 0) {
    throw new Error('Bundle ID must be a non-empty string');
  }
  if (!isNonZeroAddress(tokenAddress)) {
    throw new Error(`Invalid bundle token address: ${tokenAddress}`);
  }
  if (!Array.isArray(receipts) || receipts.length === 0) {
    throw new Error('Cannot create an empty settlement bundle');
  }
  if (typeof verifyReceiptAuthorization !== 'function') {
    throw new Error('Trusted receipt authorization verifier is required');
  }

  const seenNonces = new Set<string>();
  const seenReceiptIds = new Set<string>();
  let totalVolume = 0n;
  const receiptHashes: `0x${string}`[] = [];

  for (const receipt of receipts) {
    // Proof lookup is by receiptId, so a blank or repeated id makes inclusion proofs ambiguous.
    if (typeof receipt.receiptId !== 'string' || receipt.receiptId.trim() === '') {
      throw new Error(`Invalid receipt ID: ${receipt.receiptId}`);
    }
    if (seenReceiptIds.has(receipt.receiptId)) {
      throw new Error(`Duplicate receipt ID detected within bundle: ${receipt.receiptId}`);
    }
    seenReceiptIds.add(receipt.receiptId);

    if (receipt.tokenAddress.toLowerCase() !== tokenAddress.toLowerCase()) {
      throw new Error(
        `Token mismatch: receipt ${receipt.receiptId} has token ${receipt.tokenAddress}, expected ${tokenAddress}`
      );
    }

    const nonceKey = `${receipt.payer.toLowerCase()}:${receipt.nonce.toLowerCase()}`;
    if (seenNonces.has(nonceKey)) {
      throw new Error(`Duplicate nonce detected within bundle: ${receipt.nonce} for ${receipt.payer}`);
    }
    seenNonces.add(nonceKey);

    const hash = hashReceipt(receipt);
    // 同步授权验证器必须明确返回 true；Promise 等真值不能批准票据。
    if (verifyReceiptAuthorization({ ...receipt }) !== true) {
      throw new Error(`Receipt authorization rejected: ${receipt.receiptId}`);
    }
    receiptHashes.push(hash);
    totalVolume += receipt.amount;
  }

  const merkleRoot = computeReceiptMerkleRoot(receiptHashes);
  // EIP-3009 signatures authorize exact payer/recipient edges. Net balances are
  // analytical only; executing newly inferred edges needs a separate clearing contract.
  const netTransfers = receipts.map(({ payer, recipient, amount }) => ({ payer, recipient, amount }));
  const gasSavings = computeAmortizedGasSavings(
    receipts.length,
    netTransfers.length,
    baseTxGas,
    perTransferGas
  );

  return {
    bundleId,
    tokenAddress,
    receipts: receipts.map((receipt) => ({ ...receipt })),
    receiptCount: receipts.length,
    totalVolume,
    merkleRoot,
    netTransfers,
    gasSavings,
    status: 'pending',
    createdAt: Date.now(),
  };
}

/**
 * Generates an inclusion audit proof for a specific receipt within a settlement bundle.
 */
export function generateReceiptProof(
  receiptId: string,
  bundle: SettlementBundle
): ReceiptInclusionProof {
  const targetIndex = bundle.receipts.findIndex((r) => r.receiptId === receiptId);
  if (targetIndex === -1) {
    throw new Error(`Receipt ${receiptId} not found in bundle ${bundle.bundleId}`);
  }

  const receiptHashes = bundle.receipts.map((r) => hashReceipt(r));
  const targetHash = receiptHashes[targetIndex];

  let currentLayer = [...receiptHashes];
  let currentIndex = targetIndex;
  const auditPath: `0x${string}`[] = [];

  while (currentLayer.length > 1) {
    const nextLayer: `0x${string}`[] = [];
    const isOddIndex = currentIndex % 2 === 1;
    const siblingIndex = isOddIndex ? currentIndex - 1 : currentIndex + 1;

    if (siblingIndex < currentLayer.length) {
      auditPath.push(currentLayer[siblingIndex]);
    } else {
      // Duplicated odd leaf
      auditPath.push(currentLayer[currentIndex]);
    }

    for (let i = 0; i < currentLayer.length; i += 2) {
      if (i + 1 < currentLayer.length) {
        nextLayer.push(combineMerklePair(currentLayer[i], currentLayer[i + 1]));
      } else {
        nextLayer.push(combineMerklePair(currentLayer[i], currentLayer[i]));
      }
    }

    currentIndex = Math.floor(currentIndex / 2);
    currentLayer = nextLayer;
  }

  return {
    receiptId,
    receipt: { ...bundle.receipts[targetIndex] },
    receiptHash: targetHash,
    leafIndex: targetIndex,
    auditPath,
    merkleRoot: bundle.merkleRoot,
  };
}

/**
 * Verifies cryptographic Merkle inclusion of a receipt proof against the recorded root.
 */
export function verifyReceiptInclusionProof(
  proof: ReceiptInclusionProof,
  expectedRoot: `0x${string}`
): boolean {
  try {
    // 导入的数据不受静态类型约束；整个验证边界统一拒绝畸形数据，不能向调用方抛异常。
    const isHash = (value: unknown): value is `0x${string}` => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value);
    if (
      !proof ||
      typeof proof !== 'object' ||
      !proof.receipt ||
      typeof proof.receipt !== 'object' ||
      typeof proof.receiptId !== 'string' ||
      proof.receiptId.trim() === '' ||
      !isHash(expectedRoot) ||
      !isHash(proof.merkleRoot) ||
      !isHash(proof.receiptHash) ||
      proof.merkleRoot.toLowerCase() !== expectedRoot.toLowerCase() ||
      !Array.isArray(proof.auditPath) ||
      proof.auditPath.length > 256 ||
      !proof.auditPath.every(isHash) ||
      !Number.isSafeInteger(proof.leafIndex) ||
      proof.leafIndex < 0 ||
      (proof.auditPath.length < 53 && proof.leafIndex >= 2 ** proof.auditPath.length)
    ) {
      return false;
    }
    if (
      proof.receipt.receiptId !== proof.receiptId ||
      hashReceipt(proof.receipt).toLowerCase() !== proof.receiptHash.toLowerCase()
    ) {
      return false;
    }
    let current = proof.receiptHash.toLowerCase() as `0x${string}`;
    for (const sibling of proof.auditPath) {
      current = combineMerklePair(current, sibling);
    }
    return current.toLowerCase() === expectedRoot.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Records a settlement only after an integration confirms the transaction and
 * every authorized transfer. The in-memory nonce set must be persisted by the caller.
 */
export function executeSettlementBundle(
  bundle: SettlementBundle,
  txHash: `0x${string}`,
  settledNonceRegistry: Set<string>,
  confirmOnChainSettlement: (bundle: SettlementBundle, txHash: `0x${string}`) => boolean
): { settledBundle: SettlementBundle; newlySettledNonces: string[] } {
  // Fix the bundle contents before validation or callbacks can observe them.
  const snapshot = structuredClone(bundle);
  if (snapshot.status !== 'pending') {
    throw new Error(`Cannot settle bundle ${snapshot.bundleId} with current status: ${snapshot.status}`);
  }
  if (
    typeof txHash !== 'string' ||
    !/^0x[0-9a-fA-F]{64}$/.test(txHash) ||
    /^0x0{64}$/i.test(txHash)
  ) {
    throw new Error(`Invalid settlement transaction hash: ${txHash}`);
  }
  if (typeof confirmOnChainSettlement !== 'function') {
    throw new Error('Trusted on-chain settlement confirmation is required');
  }
  if (computeReceiptMerkleRoot(snapshot.receipts.map(hashReceipt)).toLowerCase() !== snapshot.merkleRoot.toLowerCase()) {
    throw new Error('Settlement bundle receipts do not match its Merkle root');
  }

  const newlySettledNonces: string[] = [];
  const seenNonces = new Set<string>();

  for (const receipt of snapshot.receipts) {
    const scopedKey = `${receipt.payer.toLowerCase()}:${receipt.tokenAddress.toLowerCase()}:${receipt.nonce.toLowerCase()}`;
    if (seenNonces.has(scopedKey)) {
      throw new Error(`Duplicate nonce detected within bundle: ${receipt.nonce} for ${receipt.payer}`);
    }
    seenNonces.add(scopedKey);
    if (settledNonceRegistry.has(scopedKey)) {
      throw new Error(
        `Settlement replay detected: nonce ${receipt.nonce} already finalized on-chain for payer ${receipt.payer}`
      );
    }
    newlySettledNonces.push(scopedKey);
  }

  if (confirmOnChainSettlement(structuredClone(snapshot), txHash) !== true) {
    throw new Error('Trusted on-chain settlement confirmation is required');
  }

  const settledBundle: SettlementBundle = {
    ...snapshot,
    status: 'settled',
    settlementTxHash: txHash,
    settledAt: Date.now(),
  };
  for (const nonce of newlySettledNonces) settledNonceRegistry.add(nonce);

  return {
    settledBundle,
    newlySettledNonces,
  };
}
