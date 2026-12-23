// 一括操作（再インストール・インストール・更新・アンインストール）は同時に 1 つだけ。
// 同じフォルダを 2 つの処理が入れ替えると、互いに失敗させるため。

let active = false;

/** 開始できれば解放関数を返す。別の一括操作があれば undefined */
export function tryStartBulkRun(): (() => void) | undefined {
  if (active) {
    return undefined;
  }
  active = true;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      active = false;
    }
  };
}

/** task の間だけ占有する。使用中なら onBusy を呼んで何もしない */
export async function runExclusiveBulk<T>(
  onBusy: () => void,
  task: () => Promise<T>,
): Promise<T | undefined> {
  const release = tryStartBulkRun();
  if (!release) {
    onBusy();
    return undefined;
  }
  try {
    return await task();
  } finally {
    release();
  }
}
