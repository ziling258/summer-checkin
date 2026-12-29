// 本地壁纸只存入当前浏览器，数据库永远不接收文件内容或 blob 地址。
export async function localWallpaper(owner: string, file?: File | null): Promise<File | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("study-wallpapers", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("images");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<File | undefined>((resolve, reject) => {
      const tx = db.transaction("images", file === undefined ? "readonly" : "readwrite");
      const store = tx.objectStore("images");
      const req =
        file === undefined ? store.get(owner) : file ? store.put(file, owner) : store.delete(owner);
      tx.oncomplete = () => resolve(file === undefined ? req.result : (file ?? undefined));
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
