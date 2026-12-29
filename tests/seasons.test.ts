import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asSceneType, DEFAULT_SCENE, SCENE_COPY, SEASONS } from "../src/lib/scene-meta";

test("旧场景偏好迁移到相应季节，非法数据回退到默认场景", () => {
  assert.equal(asSceneType("rain"), "summer");
  assert.equal(asSceneType("snow"), "winter");
  assert.equal(asSceneType("cloud"), "autumn");
  for (const invalid of [null, undefined, {}, "toString", ""]) {
    assert.equal(asSceneType(invalid), DEFAULT_SCENE);
  }
});

test("每个季节都有独立的背景、缩略图、配乐和环境声", () => {
  assert.deepEqual(SEASONS, ["spring", "summer", "autumn", "winter"]);
  const files = new Set<string>();
  for (const id of SEASONS) {
    assert.equal(asSceneType(id), id);
    const item = SCENE_COPY[id];
    assert.ok(item.visitRecordText.includes(item.labelLong));
    for (const path of [item.image, item.thumb, `/seasons/${id}.mp3`, `/seasons/${id}-air.mp3`]) {
      const data = readFileSync(`public${path}`);
      assert.ok(data.length > 1024, path);
      if (path.endsWith(".webp")) assert.equal(data.toString("ascii", 8, 12), "WEBP");
      else assert.ok(data.toString("ascii", 0, 3) === "ID3" || data[0] === 0xff);
      files.add(path);
    }
  }
  assert.equal(files.size, 16);
});
