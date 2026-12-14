export interface AddendumChange {
  page: number;
  changeType: 'added' | 'removed' | 'modified';
  previousText?: string;
  currentText?: string;
}

export interface AddendumDiffResult {
  totalChanges: number;
  addedCount: number;
  removedCount: number;
  changes: AddendumChange[];
}

export function diffDocumentPages(
  previousPages: Array<{ page: number; text: string }>,
  currentPages: Array<{ page: number; text: string }>
): AddendumDiffResult {
  const prevSet = new Map<string, number>();
  const currSet = new Map<string, number>();

  for (const p of previousPages) {
    for (const line of (p.text || '').split('\n').map((l) => l.trim()).filter((l) => l.length >= 6)) {
      if (!prevSet.has(line)) prevSet.set(line, p.page);
    }
  }

  for (const p of currentPages) {
    for (const line of (p.text || '').split('\n').map((l) => l.trim()).filter((l) => l.length >= 6)) {
      if (!currSet.has(line)) currSet.set(line, p.page);
    }
  }

  const changes: AddendumChange[] = [];
  for (const [line, page] of currSet.entries()) {
    if (!prevSet.has(line)) {
      changes.push({ page, changeType: 'added', currentText: line.slice(0, 300) });
    }
  }
  for (const [line, page] of prevSet.entries()) {
    if (!currSet.has(line)) {
      changes.push({ page, changeType: 'removed', previousText: line.slice(0, 300) });
    }
  }

  return {
    totalChanges: changes.length,
    addedCount: changes.filter((c) => c.changeType === 'added').length,
    removedCount: changes.filter((c) => c.changeType === 'removed').length,
    changes: changes.slice(0, 100),
  };
}
