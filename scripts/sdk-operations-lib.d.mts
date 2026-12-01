export interface SdkOperationEntry {
  sdk: string;
  /** The code of the example. */
  example: string;
}

export interface OperationsTableEntry extends SdkOperationEntry {
  method: string;
  path: string;
}

export function loadSdkOperations(root: URL): Promise<Record<string, SdkOperationEntry>>;
export function operationsTable(operations: Record<string, { method: string; path: string }>, sdkOperations: Record<string, SdkOperationEntry>): OperationsTableEntry[];
