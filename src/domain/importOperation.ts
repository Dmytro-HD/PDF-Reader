// The file is committed before the DB row. Startup reconciliation handles process termination.
export async function commitImport(steps: {
  copy: () => Promise<void>;
  commitFile: () => Promise<void>;
  insertRecord: () => Promise<void>;
  rollbackFiles: () => Promise<void>;
}): Promise<void> {
  try {
    await steps.copy();
    await steps.commitFile();
    await steps.insertRecord();
  } catch (error) {
    // Preserve the original cause even if storage also rejects cleanup.
    await steps.rollbackFiles().catch(() => undefined);
    throw error;
  }
}
