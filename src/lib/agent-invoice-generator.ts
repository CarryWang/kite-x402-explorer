import { keccak256, stringToHex } from 'viem';

/**
 * Autonomous AI Agent Micro-Invoice & Cryptographic Payment Request Generator.
 * Enables AI agents to create standardized, verifiable, tamper-evident invoices
 * for machine-to-machine x402 services.
 */

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPriceAtomic: bigint;
  totalAtomic: bigint;
}

export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'SETTLED' | 'EXPIRED' | 'CANCELLED';

export interface MicroInvoice {
  invoiceId: string;
  issuerAgent: string;
  payerAgent: string;
  recipientAddress: string;
  network: string;
  currencySymbol: string;
  lineItems: InvoiceLineItem[];
  subtotalAtomic: bigint;
  discountAtomic: bigint;
  totalAmountAtomic: bigint;
  status: InvoiceStatus;
  createdAt: number;
  expiresAt: number;
  settledAt?: number;
  settlementTxHash?: string;
  invoiceChecksum: string;
}

export interface CreateInvoiceParams {
  issuerAgent: string;
  payerAgent: string;
  recipientAddress: string;
  network: string;
  currencySymbol?: string;
  items: Array<{
    id: string;
    description: string;
    quantity: number;
    unitPriceAtomic: bigint;
  }>;
  discountAtomic?: bigint;
  ttlSeconds?: number;
}

export class AgentInvoiceGenerator {
  private invoices: Map<string, MicroInvoice> = new Map();
  // 验证回调可能重入：临时预留发票和链内交易标识，失败时释放。
  private settlingInvoices = new Set<string>();
  private verifyingTxHashes = new Set<string>();
  private settledTxHashes: Set<string> = new Set();

  /**
   * Generates a new micro-invoice for autonomous agent payment.
   */
  public createInvoice(params: CreateInvoiceParams): MicroInvoice {
    if (!params || typeof params !== 'object' || !Array.isArray(params.items) || params.items.length === 0) {
      throw new Error('Invoice must contain at least one line item');
    }
    for (const field of ['issuerAgent', 'payerAgent', 'recipientAddress', 'network'] as const) {
      if (typeof params[field] !== 'string' || params[field].trim().length === 0) {
        throw new Error(`Invoice ${field} must be a non-empty string`);
      }
    }
    if (params.currencySymbol !== undefined &&
        (typeof params.currencySymbol !== 'string' || params.currencySymbol.trim().length === 0)) {
      throw new Error('Invoice currencySymbol must be a non-empty string');
    }

    const now = Date.now();
    const ttlSeconds = params.ttlSeconds ?? 3600;
    if (typeof ttlSeconds !== 'number' || !Number.isFinite(ttlSeconds)) {
      throw new Error('Invalid invoice lifetime');
    }
    const ttlMs = ttlSeconds * 1000;
    const expiresAt = now + ttlMs;
    // 保留有限的历史 TTL 用于已过期记录，但拒绝永不过期的 NaN/Infinity 和失真时间戳。
    if (!Number.isFinite(ttlMs) || !Number.isSafeInteger(expiresAt)) {
      throw new Error('Invalid invoice lifetime');
    }

    let subtotalAtomic = 0n;
    const lineItems: InvoiceLineItem[] = params.items.map((item) => {
      if (!item || typeof item !== 'object') {
        throw new Error('Invoice line item must be an object');
      }
      if (typeof item.id !== 'string' || item.id.trim().length === 0 ||
          typeof item.description !== 'string') {
        throw new Error('Invoice line item requires an id and description');
      }
      if (typeof item.quantity !== 'number' || !Number.isSafeInteger(item.quantity) || item.quantity <= 0) {
        throw new Error(`Quantity must be a positive safe integer for item ${item.id}`);
      }
      if (typeof item.unitPriceAtomic !== 'bigint' || item.unitPriceAtomic < 0n) {
        throw new Error(`Invalid quantity or unit price for item ${item.id}`);
      }
      const totalAtomic = item.unitPriceAtomic * BigInt(item.quantity);
      subtotalAtomic += totalAtomic;
      return {
        id: item.id,
        description: item.description,
        quantity: item.quantity,
        unitPriceAtomic: item.unitPriceAtomic,
        totalAtomic,
      };
    });

    const discountAtomic = params.discountAtomic ?? 0n;
    if (typeof discountAtomic !== 'bigint' || discountAtomic < 0n || discountAtomic > subtotalAtomic) {
      throw new Error('Discount must be a non-negative bigint not exceeding subtotal amount');
    }
    const totalAmountAtomic = subtotalAtomic - discountAtomic;

    const invoiceId = `inv_${now}_${Math.random().toString(36).substring(2, 9)}`;
    const invoice: MicroInvoice = {
      invoiceId,
      issuerAgent: params.issuerAgent.trim().toLowerCase(),
      payerAgent: params.payerAgent.trim().toLowerCase(),
      recipientAddress: params.recipientAddress.trim().toLowerCase(),
      network: params.network.trim(),
      currencySymbol: params.currencySymbol?.trim() ?? 'USDC',
      lineItems,
      subtotalAtomic,
      discountAtomic,
      totalAmountAtomic,
      status: 'ISSUED',
      createdAt: now,
      expiresAt,
      invoiceChecksum: '',
    };
    invoice.invoiceChecksum = this.calculateChecksum(invoice);

    this.invoices.set(invoiceId, invoice);
    return this.copyInvoice(invoice);
  }

  /**
   * Marks an invoice as settled upon receiving on-chain transaction hash.
   */
  public markSettled(
    invoiceId: string,
    txHash: string,
    verifyPayment?: (invoice: Readonly<MicroInvoice>, txHash: string) => boolean
  ): MicroInvoice {
    if (typeof txHash !== 'string' || txHash.trim().length === 0) {
      throw new Error('Settlement transaction already used or missing');
    }
    // 同一笔交易哈希的大小写和首尾空白不应被当作不同的付款再次结算。
    txHash = txHash.trim();
    const invoice = this.invoices.get(invoiceId);
    if (!invoice) {
      throw new Error(`Invoice ${invoiceId} not found`);
    }

    if (this.settlingInvoices.has(invoiceId)) {
      throw new Error('Invoice settlement verification already in progress');
    }
    if (invoice.status !== 'ISSUED') {
      throw new Error(`Cannot settle an invoice with status ${invoice.status}`);
    }

    if (Date.now() >= invoice.expiresAt) {
      invoice.status = 'EXPIRED';
      throw new Error(`Invoice ${invoiceId} has expired`);
    }
    if (this.calculateChecksum(invoice) !== invoice.invoiceChecksum) {
      throw new Error('Invoice checksum mismatch');
    }
    if (typeof txHash !== 'string' || txHash.trim().length === 0) {
      throw new Error('Settlement transaction already used or missing');
    }
    // 哈希两端的空白不改变交易身份：验证、去重键和落账记录必须使用同一个规范化值。
    const normalizedTxHash = txHash.trim();
    const txKey = `${invoice.network.toLowerCase()}:${normalizedTxHash.toLowerCase()}`;
    if (this.settledTxHashes.has(txKey)) {
      throw new Error('Settlement transaction already used or missing');
    }
    if (this.verifyingTxHashes.has(txKey)) {
      throw new Error('Settlement transaction verification already in progress');
    }
    this.settlingInvoices.add(invoiceId);
    this.verifyingTxHashes.add(txKey);
    try {
      // 付款验证必须同步明确返回 true；Promise 等真值不能提前完成结算。
      const verified = verifyPayment?.(this.copyInvoice(invoice), normalizedTxHash);
      if (verified !== true) {
        throw new Error('Settlement payment verification failed');
      }
      invoice.status = 'SETTLED';
      invoice.settledAt = Date.now();
      invoice.settlementTxHash = normalizedTxHash;
      this.settledTxHashes.add(txKey);
      return this.copyInvoice(invoice);
    } finally {
      this.settlingInvoices.delete(invoiceId);
      this.verifyingTxHashes.delete(txKey);
    }
  }

  /**
   * Retrieves an invoice by ID, checking expiration if still ISSUED.
   */
  public getInvoice(invoiceId: string): MicroInvoice | undefined {
    const invoice = this.invoices.get(invoiceId);
    if (invoice && invoice.status === 'ISSUED' && Date.now() >= invoice.expiresAt) {
      invoice.status = 'EXPIRED';
    }
    return invoice && this.copyInvoice(invoice);
  }

  /**
   * Lists invoices by payer or issuer.
   */
  public listByAgent(agentAddress: string): MicroInvoice[] {
    if (typeof agentAddress !== 'string' || agentAddress.trim().length === 0) {
      throw new Error('Agent address must be a non-empty string');
    }
    const addr = agentAddress.trim().toLowerCase();
    const now = Date.now();
    return Array.from(this.invoices.values()).filter(
      (inv) => inv.issuerAgent === addr || inv.payerAgent === addr
    ).map((inv) => {
      // 列表和单条查询采用相同的到期边界，避免继续展示为可结算的 ISSUED。
      if (inv.status === 'ISSUED' && now >= inv.expiresAt) inv.status = 'EXPIRED';
      return this.copyInvoice(inv);
    });
  }

  private copyInvoice(invoice: MicroInvoice): MicroInvoice {
    return { ...invoice, lineItems: invoice.lineItems.map((item) => ({ ...item })) };
  }

  private calculateChecksum(invoice: MicroInvoice): string {
    const payload = [
      invoice.invoiceId, invoice.issuerAgent, invoice.payerAgent,
      invoice.recipientAddress, invoice.network, invoice.currencySymbol,
      invoice.lineItems.map((item) => [item.id, item.description, item.quantity, item.unitPriceAtomic.toString()]),
      invoice.subtotalAtomic.toString(), invoice.discountAtomic.toString(),
      invoice.totalAmountAtomic.toString(), invoice.createdAt, invoice.expiresAt,
    ];
    return keccak256(stringToHex(JSON.stringify(payload)));
  }
}
