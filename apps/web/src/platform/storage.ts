// The roll and own films live only on this device. Ask the browser not to throw them away when space gets tight.

export async function persistStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage
    return (await storage.persisted?.()) || (await storage.persist?.()) || false
  } catch {
    return false
  }
}

export async function storageEstimate(): Promise<{ usedBytes: number; quotaBytes: number; persisted: boolean }> {
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate()
    return { usedBytes: usage, quotaBytes: quota, persisted: (await navigator.storage.persisted?.()) ?? false }
  } catch {
    return { usedBytes: 0, quotaBytes: 0, persisted: false }
  }
}
