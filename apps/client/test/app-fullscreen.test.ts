import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync('src/App.vue', 'utf8');
const mod = readFileSync('src/composables/appFullscreen.ts', 'utf8');

describe('App 全屏接线（App.vue）', () => {
  it('APP-PLUS 下 onLaunch/onShow 经 enterFullscreen 调用 enterAppFullscreen', () => {
    expect(app).toContain("import { enterAppFullscreen } from './composables/appFullscreen'");
    // 接线闸（防「定义了 enterFullscreen 但没接」死代码）
    expect(app).toMatch(/onLaunch\(\)\s*\{\s*enterFullscreen\(\)/);
    expect(app).toMatch(/onShow\(\)\s*\{\s*enterFullscreen\(\)/);
    // #ifdef APP-PLUS … #endif 必须真正包住调用（H5 下整块剥除）
    const block = app.match(/#ifdef APP-PLUS([\s\S]*?)#endif/);
    expect(block, 'App.vue 缺 #ifdef APP-PLUS … #endif 块').not.toBeNull();
    expect(block![1]).toContain('enterAppFullscreen()');
  });
});

describe('App 全屏实现模块（appFullscreen.ts）', () => {
  it('setFullscreen + 原生 WindowInsetsController（API 30+）+ 旧 flags 回退都在模块内', () => {
    expect(mod).toContain('setFullscreen');
    expect(mod).toContain('isFullscreen');
    expect(mod).toContain('setDecorFitsSystemWindows');
    expect(mod).toContain('getInsetsController');
    expect(mod).toContain("'setSystemBarsBehavior'");
    expect(mod).toContain("'hide'");
    expect(mod).toContain('setSystemUiVisibility');
    expect(mod).toContain('runtimeMainActivity');
    // 平台判定：仅 Android 才按全屏态清零 inset
    expect(mod).toContain("toLowerCase() === 'android'");
  });
});
