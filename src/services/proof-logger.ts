import type { PaymentProofRecord } from '../types/proof.js';
import { isProofRecord } from '../lib/proof-schema.js';
import { hasPrivateFields, redactProof } from '../lib/proof-privacy.js';

const STORAGE_KEY = 'kite_x402_proof_records_v1';
type ProofUpdateListener = (proofs: PaymentProofRecord[]) => void;
const listeners: Set<ProofUpdateListener> = new Set();
let storageWindow: Window | null = null;

export const MAX_STORED_PROOFS = 100;

/** Read existing v1 records, scrubbing legacy signatures even on a read-only visit. */
export function getStoredProofs(): PaymentProofRecord[] {
  return readProofSnapshot() ?? [];
}

// A failed read is safe to display as an empty list, but never safe to write back.
function readProofSnapshot(): PaymentProofRecord[] | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    console.warn('Failed to read stored payment proofs from localStorage');
    return null;
  }
  try {
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const proofs = parsed.filter(isProofRecord).slice(0, MAX_STORED_PROOFS).map(redactProof);
    if (parsed.some(hasPrivateFields)) {
      try {
        // Do not replace a newer snapshot written by another tab during migration.
        if (localStorage.getItem(STORAGE_KEY) === raw) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(proofs));
        }
      } catch {
        // Never fall back to exposing signatures if storage is read-only. Retry on the next read.
        console.warn('Could not remove legacy authorization data from proof storage');
      }
    }
    return proofs;
  } catch {
    console.warn('Failed to read stored payment proofs from localStorage');
    return [];
  }
}

/**
 * Saves a payment proof record to local storage and alerts active listeners.
 */
export function saveProof(
  proofData: Omit<PaymentProofRecord, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): PaymentProofRecord | null {
  const current = readProofSnapshot();
  if (current === null) return null;

  const candidate = {
    ...proofData,
    id: proofData.id || `prf_${Math.random().toString(36).substring(2, 8)}_${Date.now().toString(36)}`,
    timestamp: proofData.timestamp || new Date().toISOString(),
  };

  if (!isProofRecord(candidate)) throw new Error('Invalid payment proof');
  const newRecord = redactProof(candidate);
  const updated = [newRecord, ...current].slice(0, MAX_STORED_PROOFS);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed to write payment proof to localStorage', err);
    // 写入未提交时不能向订阅者发布不存在的回执，也不能返回已保存的记录。
    return null;
  }

  notifyListeners(updated);
  return newRecord;
}

const newestFirst = (a: PaymentProofRecord, b: PaymentProofRecord) => Date.parse(b.timestamp) - Date.parse(a.timestamp);

/**
 * Imports an array of payment proof records into local storage, merging and deduplicating by ID.
 * The merged list is ordered newest first and keeps the MAX_STORED_PROOFS newest records, so
 * importing old receipts never pushes out newer local ones. `skipped` counts new records that
 * were not kept because they are older than all retained records.
 */
export function importProofs(
  incoming: PaymentProofRecord[],
  confirmRemoval?: (count: number) => boolean,
): { added: number; skipped: number; total: number; error?: string; cancelled?: boolean } {
  if (!incoming || incoming.length === 0) {
    return { added: 0, skipped: 0, total: getStoredProofs().length };
  }

  const current = readProofSnapshot();
  if (current === null) {
    return { added: 0, skipped: 0, total: 0, error: 'Failed to read existing proofs' };
  }
  const existingIds = new Set(current.map((p) => p.id));
  const newRecords: PaymentProofRecord[] = [];

  for (const record of incoming) {
    if (!isProofRecord(record)) continue;
    if (!existingIds.has(record.id)) {
      newRecords.push(redactProof(record));
      existingIds.add(record.id);
    }
  }

  // Stable sort: on equal timestamps local records stay ahead of imported ones.
  const updated = [...current, ...newRecords].sort(newestFirst).slice(0, MAX_STORED_PROOFS);
  const kept = new Set(updated.map((p) => p.id));
  const added = newRecords.filter((p) => kept.has(p.id)).length;
  const skipped = newRecords.length - added;

  const removed = current.length + added - updated.length;
  if (removed > 0 && confirmRemoval) {
    const unchanged = { added: 0, skipped: 0, total: current.length };
    if (!confirmRemoval(removed)) return { ...unchanged, cancelled: true };
    // Another tab may have changed the history while the prompt was open.
    const latest = readProofSnapshot();
    if (latest === null || JSON.stringify(latest) !== JSON.stringify(current)) {
      return { ...unchanged, error: 'Could not verify unchanged proof history. Review your records and retry the import.' };
    }
  }

  if (added > 0) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (err) {
      console.error('Failed to write imported proofs to localStorage', err);
      // 导入结果只在存储提交成功后才算已加入，失败时保留现有列表并报告错误。
      return { added: 0, skipped: 0, total: current.length, error: 'Failed to persist imported proofs' };
    }
    notifyListeners(updated);
    return { added, skipped, total: updated.length };
  }

  return { added: 0, skipped, total: current.length };
}

/**
 * Deletes a single proof record by ID.
 */
export function deleteProof(id: string, onFailure?: () => void): void {
  const current = readProofSnapshot();
  if (current === null) {
    onFailure?.();
    return;
  }
  const updated = current.filter((p) => p.id !== id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed to remove payment proof from localStorage', err);
    // 存储未提交时保留抽屉现有记录，不能通知组件删除已成功。
    onFailure?.();
    return;
  }
  notifyListeners(updated);
}

/**
 * Clears all proof records from local storage.
 */
export function clearAllProofs(onFailure?: () => void): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.error('Failed to clear payment proofs from localStorage', err);
    // 清空被浏览器拒绝时，持久化回执仍存在，不发布虚假的空列表。
    onFailure?.();
    return;
  }
  notifyListeners([]);
}

function handleProofStorageChange(event: StorageEvent): void {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  try {
    if (event.storageArea !== storageWindow?.localStorage) return;
  } catch {
    return;
  }
  // Read the latest snapshot, never the stale event payload. Clean records need no write.
  notifyListeners(getStoredProofs());
}

/**
 * Subscribes a React component to proof storage changes.
 */
export function subscribeToProofs(listener: ProofUpdateListener): () => void {
  listeners.add(listener);
  if (!storageWindow && typeof window !== 'undefined') {
    storageWindow = window;
    storageWindow.addEventListener('storage', handleProofStorageChange);
  }
  return () => {
    listeners.delete(listener);
    // 多组件共用一个窗口监听，最后一个取消时清理，避免重挂载累积订阅。
    if (listeners.size === 0 && storageWindow) {
      storageWindow.removeEventListener('storage', handleProofStorageChange);
      storageWindow = null;
    }
  };
}

function notifyListeners(proofs: PaymentProofRecord[]): void {
  listeners.forEach((fn) => {
    try {
      // 每个订阅者独立持有 JSON 快照，避免组件修改传播为其他组件的支付证据。
      fn(JSON.parse(JSON.stringify(proofs)) as PaymentProofRecord[]);
    } catch (e) {
      console.error('Error notifying proof listener', e);
    }
  });
}
